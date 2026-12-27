import { num, round2, round4, sql, sqlOne, withTransaction } from "./db";
import { fuzzyMatch } from "./fuzzy";
import type { InventoryItem, InventoryMovement } from "./types";

function mapItem(row: Record<string, unknown>): InventoryItem {
  return {
    id: num(row.id),
    name: String(row.name ?? ""),
    model: String(row.model ?? ""),
    unit: String(row.unit ?? "件"),
    quantity: num(row.quantity),
    avg_cost: num(row.avg_cost),
    min_stock: num(row.min_stock),
    location: String(row.location ?? ""),
    supplier_id: row.supplier_id ? num(row.supplier_id) : null,
    supplier_name: row.supplier_name ? String(row.supplier_name) : "",
    notes: String(row.notes ?? ""),
    stock_value: round2(num(row.quantity) * num(row.avg_cost)),
    low_stock: num(row.quantity) <= num(row.min_stock),
    updated_at: asTime(row.updated_at),
    created_at: asTime(row.created_at),
  };
}

function mapMovement(row: Record<string, unknown>): InventoryMovement {
  return {
    id: num(row.id),
    inventory_item_id: num(row.inventory_item_id),
    item_name: String(row.item_name ?? ""),
    item_model: String(row.item_model ?? ""),
    type: String(row.type ?? ""),
    quantity_delta: num(row.quantity_delta),
    balance_after: num(row.balance_after),
    unit_cost: num(row.unit_cost),
    ref_type: String(row.ref_type ?? "manual"),
    ref_id: row.ref_id ? num(row.ref_id) : null,
    ref_no: String(row.ref_no ?? ""),
    note: String(row.note ?? ""),
    created_at: asTime(row.created_at),
  };
}

function asTime(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

const itemSelect = `
  select i.*, s.name as supplier_name
  from inventory_items i
  left join suppliers s on s.id = i.supplier_id
`;

export async function listInventory(query = "", lowOnly = false): Promise<InventoryItem[]> {
  const rows = await sql<Record<string, unknown>>(`${itemSelect} order by i.name, i.model, i.id`);
  return rows.map(mapItem).filter((item) => {
    if (lowOnly && !item.low_stock) return false;
    if (!query.trim()) return true;
    return fuzzyMatch(`${item.name} ${item.model} ${item.location} ${item.notes} ${item.supplier_name}`, query);
  });
}

export async function inventorySummary() {
  const row = await sqlOne<{ sku_count: string; total_qty: string; total_value: string; low_stock_count: string }>(
    `select count(*)::text as sku_count,
            coalesce(sum(quantity),0)::text as total_qty,
            coalesce(sum(quantity * avg_cost),0)::text as total_value,
            count(*) filter (where quantity <= min_stock)::text as low_stock_count
     from inventory_items`,
  );
  return {
    sku_count: Number(row?.sku_count ?? 0),
    total_qty: round2(num(row?.total_qty)),
    total_value: round2(num(row?.total_value)),
    low_stock_count: Number(row?.low_stock_count ?? 0),
  };
}

export async function listInventoryLookup(): Promise<Array<{ name: string; model: string; quantity: number; unit: string }>> {
  const rows = await sql<Record<string, unknown>>("select name, model, quantity, unit from inventory_items");
  return rows.map((row) => ({
    name: String(row.name ?? ""),
    model: String(row.model ?? ""),
    quantity: num(row.quantity),
    unit: String(row.unit ?? ""),
  }));
}

export async function findInventoryItem(name: string, model: string): Promise<InventoryItem | null> {
  const row = await sqlOne<Record<string, unknown>>(
    `${itemSelect} where lower(i.name)=lower($1) and lower(i.model)=lower($2)`,
    [name.trim(), model.trim()],
  );
  return row ? mapItem(row) : null;
}

export async function saveInventoryItem(input: {
  id?: number;
  name: string;
  model?: string;
  unit?: string;
  quantity?: number;
  avg_cost?: number;
  min_stock?: number;
  location?: string;
  supplier_id?: number | null;
  notes?: string;
}): Promise<InventoryItem> {
  const name = input.name.trim();
  if (!name) throw new Error("请填写品名");
  const model = (input.model ?? "").trim();
  return withTransaction(async () => {
    if (input.id) {
      const current = await sqlOne<{ id: number }>("select id from inventory_items where id=$1 for update", [input.id]);
      if (!current) throw new Error("库存商品不存在");
      await sql(
        `update inventory_items set name=$2, model=$3, unit=$4, min_stock=$5, location=$6, supplier_id=$7, notes=$8, updated_at=now()
         where id=$1`,
        [input.id, name, model, input.unit?.trim() || "件", num(input.min_stock), input.location ?? "", input.supplier_id || null, input.notes ?? ""],
      );
      const updated = await sqlOne<Record<string, unknown>>(`${itemSelect} where i.id=$1`, [input.id]);
      if (!updated) throw new Error("库存商品不存在");
      return mapItem(updated);
    }
    const exists = await findInventoryItem(name, model);
    if (exists) throw new Error("相同品名和型号的库存商品已存在");
    let created: { id: number } | null = null;
    try {
      created = await sqlOne<{ id: number }>(
        `insert into inventory_items (name, model, unit, quantity, avg_cost, min_stock, location, supplier_id, notes)
         values ($1,$2,$3,0,$4,$5,$6,$7,$8) returning id`,
        [name, model, input.unit?.trim() || "件", num(input.avg_cost), num(input.min_stock), input.location ?? "", input.supplier_id || null, input.notes ?? ""],
      );
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
      if (code === "23505") throw new Error("相同品名和型号的库存商品已存在");
      throw error;
    }
    if (!created) throw new Error("新增库存商品失败");
    const opening = num(input.quantity);
    if (opening > 0) {
      await applyMovement(created.id, "in", opening, num(input.avg_cost), "manual", null, "", "期初入库");
    }
    const row = await sqlOne<Record<string, unknown>>(`${itemSelect} where i.id=$1`, [created.id]);
    if (!row) throw new Error("新增库存商品失败");
    return mapItem(row);
  });
}

async function applyMovement(
  itemId: number,
  type: "in" | "out" | "adjust",
  quantity: number,
  unitCost: number,
  refType: string,
  refId: number | null,
  refNo: string,
  note: string,
): Promise<void> {
  const item = await sqlOne<{ id: number; quantity: string; avg_cost: string; name: string }>(
    "select id, quantity, avg_cost, name from inventory_items where id=$1 for update",
    [itemId],
  );
  if (!item) throw new Error("库存商品不存在");
  const current = num(item.quantity);
  let delta = 0;
  let next = current;
  const cost = unitCost > 0 ? unitCost : num(item.avg_cost);
  if (type === "in") {
    if (!(quantity > 0)) throw new Error("入库数量必须大于 0");
    delta = quantity;
    next = round4(current + quantity);
    const totalCost = current * num(item.avg_cost) + quantity * cost;
    const avg = next === 0 ? cost : round4(totalCost / next);
    await sql("update inventory_items set quantity=$2, avg_cost=$3, updated_at=now() where id=$1", [itemId, next, avg]);
  } else if (type === "out") {
    if (!(quantity > 0)) throw new Error("出库数量必须大于 0");
    if (quantity - current > 0.0001) throw new Error(`${item.name} 库存不足，当前 ${current}`);
    delta = -quantity;
    next = round4(current - quantity);
    await sql("update inventory_items set quantity=$2, updated_at=now() where id=$1", [itemId, next]);
  } else {
    if (quantity < 0) throw new Error("盘点数量不能为负数");
    next = round4(quantity);
    delta = round4(next - current);
    await sql("update inventory_items set quantity=$2, updated_at=now() where id=$1", [itemId, next]);
  }
  await sql(
    `insert into inventory_movements
      (inventory_item_id, type, quantity_delta, balance_after, unit_cost, ref_type, ref_id, ref_no, note)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [itemId, type, delta, next, cost, refType, refId, refNo, note],
  );
}

export async function moveInventory(input: {
  item_id: number;
  type: "in" | "out" | "adjust";
  quantity: number;
  unit_cost?: number;
  note?: string;
}): Promise<InventoryItem> {
  if (!["in", "out", "adjust"].includes(input.type)) throw new Error("出入库类型无效");
  return withTransaction(async () => {
    await applyMovement(input.item_id, input.type, num(input.quantity), num(input.unit_cost), "manual", null, "", input.note ?? "");
    const row = await sqlOne<Record<string, unknown>>(`${itemSelect} where i.id=$1`, [input.item_id]);
    if (!row) throw new Error("库存商品不存在");
    return mapItem(row);
  });
}

export async function listMovements(itemId?: number): Promise<InventoryMovement[]> {
  const rows = itemId
    ? await sql<Record<string, unknown>>(
        `select m.*, i.name as item_name, i.model as item_model
         from inventory_movements m join inventory_items i on i.id = m.inventory_item_id
         where m.inventory_item_id=$1 order by m.id desc limit 300`,
        [itemId],
      )
    : await sql<Record<string, unknown>>(
        `select m.*, i.name as item_name, i.model as item_model
         from inventory_movements m join inventory_items i on i.id = m.inventory_item_id
         order by m.id desc limit 300`,
      );
  return rows.map(mapMovement);
}

export async function deductDeliveryStock(noteId: number, dnNo: string, items: Array<{ product_name: string; spec: string; quantity: number }>): Promise<void> {
  for (const item of items) {
    const found = await findInventoryItem(item.product_name, item.spec);
    if (!found) continue;
    await applyMovement(found.id, "out", num(item.quantity), found.avg_cost, "delivery", noteId, dnNo, `送货单 ${dnNo} 同步扣减`);
  }
  await sql("update delivery_notes set stock_deducted=true where id=$1", [noteId]);
}

export async function restoreOrderDeliveryStock(orderId: number): Promise<void> {
  const notes = await sql<{ id: number; dn_no: string; stock_deducted: boolean }>(
    "select id, dn_no, stock_deducted from delivery_notes where sales_order_id=$1",
    [orderId],
  );
  for (const note of notes) {
    if (note.stock_deducted) await restoreDeliveryStock(note.id, note.dn_no);
  }
}

export async function restoreDeliveryStock(noteId: number, dnNo: string): Promise<void> {
  const flag = await sqlOne<{ stock_deducted: boolean }>("select stock_deducted from delivery_notes where id=$1", [noteId]);
  if (!flag?.stock_deducted) return;
  const moves = await sql<{ inventory_item_id: number; net: string; unit_cost: string }>(
    `select inventory_item_id,
            coalesce(sum(quantity_delta),0)::text as net,
            coalesce(max(unit_cost),0)::text as unit_cost
     from inventory_movements
     where ref_type='delivery' and ref_id=$1
     group by inventory_item_id`,
    [noteId],
  );
  for (const move of moves) {
    const outstanding = -num(move.net);
    if (outstanding <= 0.0001) continue;
    await applyMovement(move.inventory_item_id, "in", outstanding, num(move.unit_cost), "delivery", noteId, dnNo, `取消送货单 ${dnNo}，回补库存`);
  }
  await sql("update delivery_notes set stock_deducted=false where id=$1", [noteId]);
}
