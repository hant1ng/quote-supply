import { round2, sql, sqlOne } from "./db";

const CATALOG: Array<[string, string, string, string, number, number, number]> = [
  ["膨胀螺栓", "东明", "M8×80 镀锌", "套", 800, 0.42, 1],
  ["膨胀螺栓", "东明", "M10×100 镀锌", "套", 1200, 0.85, 1],
  ["膨胀螺栓", "东明", "M12×120 镀锌", "套", 600, 1.35, 1],
  ["镀锌六角螺栓", "东明", "M8×30 8.8级", "套", 1500, 0.18, 1],
  ["镀锌六角螺栓", "东明", "M10×40 8.8级", "套", 1000, 0.28, 1],
  ["镀锌六角螺母", "东明", "M8", "个", 2000, 0.06, 1],
  ["镀锌平垫", "东明", "M10", "个", 2000, 0.04, 1],
  ["自攻螺丝", "东明", "ST4.2×25", "盒", 40, 8.5, 1],
  ["角磨机切割片", "东成", "105mm 树脂", "片", 200, 2.35, 1],
  ["角磨机磨光片", "东成", "100mm", "片", 120, 2.8, 1],
  ["电焊条", "大西洋", "J422 3.2mm", "公斤", 80, 6.8, 1],
  ["钻头", "上工", "Φ8 直柄", "支", 60, 3.2, 1],
  ["钻头", "上工", "Φ10 直柄", "支", 40, 4.6, 1],
  ["钢丝钳", "世达", "8寸", "把", 24, 18, 1],
  ["活动扳手", "世达", "12寸", "把", 18, 26, 1],
  ["卷尺", "世达", "5m", "把", 30, 9.5, 1],
  ["美工刀", "得力", "18mm", "把", 40, 4.2, 1],
  ["玻璃胶", "之江", "300ml 透明", "支", 80, 7.8, 1],
  ["生料带", "九牧", "20m", "卷", 100, 1.1, 1],
  ["扎带", "凯士士", "4×200 黑色", "包", 50, 6.4, 1],
  ["丁腈劳保手套", "东亚", "均码 浸胶", "双", 400, 3.2, 4],
  ["帆布手套", "东亚", "均码", "双", 300, 1.6, 4],
  ["ABS安全帽", "梅思安", "白色 V型", "顶", 120, 18, 4],
  ["反光背心", "安大叔", "荧光黄", "件", 80, 12, 4],
  ["防护眼镜", "3M", "透明防雾", "副", 60, 9.5, 4],
  ["防尘口罩", "3M", "KN95", "只", 500, 1.8, 4],
  ["绝缘胶带", "正泰", "18mm 黑色", "卷", 200, 1.15, 4],
  ["绝缘胶带", "正泰", "18mm 红色", "卷", 80, 1.15, 4],
  ["安全鞋", "盾王", "42码", "双", 40, 68, 4],
  ["雨衣", "天堂", "均码", "件", 30, 22, 4],
  ["编织袋", "国产", "55×95", "条", 200, 0.85, 4],
  ["垃圾袋", "妙洁", "大号 黑色", "卷", 60, 4.5, 4],
  ["拖把", "美丽雅", "棉线", "把", 20, 16, 4],
  ["扫把", "美丽雅", "塑料", "把", 20, 12, 4],
  ["毛巾", "洁丽雅", "白色", "条", 50, 6.8, 4],
  ["肥皂", "雕牌", "洗衣皂", "块", 80, 2.4, 4],
  ["记号笔", "得力", "黑色", "支", 40, 1.6, 4],
  ["封箱胶带", "得力", "48mm", "卷", 60, 3.8, 4],
  ["A4复印纸", "得力", "70g", "包", 40, 16.5, 4],
  ["中性笔", "得力", "0.5mm 黑色", "支", 100, 1.2, 4],
];

export async function ensureLargeSample(): Promise<void> {
  await sql("update order_items set line_no = sort_order::text where line_no = ''");
  await backfillLegacyDeliveries();
  const existingOrder = await sqlOne<{ id: number }>(
    "select id from sales_orders where order_no=$1 or project_name=$2",
    ["XS-20261221-002", "西湖项目部十二月综合物资大单"],
  );
  if (existingOrder) return;
  const customer = await sqlOne<{ id: number }>("select id from customers where name=$1", ["杭州西湖建设集团有限公司"]);
  const supplierA = await sqlOne<{ id: number }>("select id from suppliers where name=$1", ["宁波永固五金有限公司"]);
  const supplierB = await sqlOne<{ id: number }>("select id from suppliers where name=$1", ["上海联创劳保用品有限公司"]);
  if (!customer || !supplierA || !supplierB) return;

  let sales = 0;
  const itemIds: number[] = [];
  const salesOrder = await sqlOne<{ id: number }>(
    `insert into sales_orders (order_no, quote_id, customer_id, amount, tax_included, tax_rate, received_amount, invoice_status, project_name, buyer_name, order_date, required_date, notes, status, created_at)
     values ($1,null,$2,0,true,0.13,8000,'部分开票',$3,'李倩','2026-12-21','2026-12-28',$4,'部分送货',$5) returning id`,
    ["DD-20261221-004", customer.id, "西湖项目部十二月综合物资大单", "客户订单 40 行，五金与劳保分两家供货，按批次送货。", "2026-12-21 10:00:00+08"],
  );
  if (!salesOrder) return;

  for (const [index, row] of CATALOG.entries()) {
    const [name, brand, spec, unit, quantity, cost, supplierSlot] = row;
    const supplierId = supplierSlot === 1 ? supplierA.id : supplierB.id;
    const customerPrice = round2(cost * 1.28);
    sales += quantity * customerPrice;
    const item = await sqlOne<{ id: number }>(
      `insert into order_items
        (sales_order_id, line_no, product_name, brand, spec, unit, quantity, item_notes, selected_supplier_id, purchase_price, customer_price, sort_order)
       values ($1,$2,$3,$4,$5,$6,$7,'',$8,$9,$10,$11) returning id`,
      [salesOrder.id, String(index + 1), name, brand, spec, unit, quantity, supplierId, cost, customerPrice, index + 1],
    );
    if (!item) continue;
    itemIds.push(item.id);
    await sql(
      `insert into price_history (product_name, brand, spec, unit, supplier_id, supplier_name, purchase_price, customer_price, source_type, source_id, source_no)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'采购',$9,$10)`,
      [
        name,
        brand,
        spec,
        unit,
        supplierId,
        supplierSlot === 1 ? "宁波永固五金有限公司" : "上海联创劳保用品有限公司",
        cost,
        customerPrice,
        salesOrder.id,
        "DD-20261221-004",
      ],
    );
  }

  await sql("update sales_orders set amount=$2 where id=$1", [salesOrder.id, round2(sales)]);
  await sql(
    `insert into receipts (sales_order_id, amount, paid_at, method, notes) values ($1,8000,'2026-12-22','转账','项目部首付款')`,
    [salesOrder.id],
  );

  const poA = await insertPo("CG-20261221-003", salesOrder.id, supplierA.id, 120, 0);
  const poB = await insertPo("CG-20261221-004", salesOrder.id, supplierB.id, 80, 20);
  const poItemIds: number[] = [];
  for (const [index, row] of CATALOG.entries()) {
    const [name, brand, spec, unit, quantity, cost, supplierSlot] = row;
    const poId = supplierSlot === 1 ? poA : poB;
    const inserted = await sqlOne<{ id: number }>(
      `insert into purchase_order_items (po_id, order_item_id, line_no, product_name, brand, spec, unit, quantity, unit_price, amount)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [poId, itemIds[index], String(index + 1), name, brand, spec, unit, quantity, cost, round2(quantity * cost)],
    );
    poItemIds.push(inserted?.id ?? 0);
  }

  await insertDelivery({
    dnNo: "SH-20261223-001",
    salesOrderId: salesOrder.id,
    supplierId: supplierA.id,
    status: "已签收",
    mode: "供应商直发",
    tracking: "SF9988123001",
    date: "2026-12-23",
    signDate: "2026-12-23",
    receiver: "李倩",
    lines: CATALOG.map((row, index) => ({ index, qty: index < 8 ? row[4] : index < 12 ? Math.round(row[4] / 2) : 0 })).filter(
      (line) => line.qty > 0 && CATALOG[line.index][6] === 1,
    ),
    itemIds,
    poItemIds,
  });
  await insertDelivery({
    dnNo: "SH-20261224-002",
    salesOrderId: salesOrder.id,
    supplierId: supplierB.id,
    status: "送货中",
    mode: "物流",
    tracking: "DB7766123002",
    date: "2026-12-24",
    signDate: null,
    receiver: "李倩",
    lines: CATALOG.map((row, index) => ({ index, qty: index >= 20 && index < 28 ? row[4] : 0 })).filter((line) => line.qty > 0),
    itemIds,
    poItemIds,
  });

  await sql("update purchase_orders set status='部分送货', paid_amount=3000 where id=$1", [poA]);
  await sql(
    `insert into payments (purchase_order_id, sales_order_id, supplier_id, direction, amount, paid_at, method, notes)
     select $1, sales_order_id, supplier_id, 'payable', 3000, '2026-12-23', '转账', '五金采购部分付款' from purchase_orders where id=$1`,
    [poA],
  );
  await sql("update purchase_orders set status='部分送货' where id=$1", [poB]);
}

async function backfillLegacyDeliveries(): Promise<void> {
  const orders = await sql<{ id: number }>(
    `select so.id from sales_orders so
     where not exists (select 1 from delivery_notes dn where dn.sales_order_id = so.id)`,
  );
  for (const order of orders) {
    const pos = await sql<Record<string, unknown>>(
      `select po.*, s.name as supplier_name from purchase_orders po
       join suppliers s on s.id = po.supplier_id
       where po.sales_order_id=$1 and po.status in ('送货中','已签收','部分送货','已完成')`,
      [order.id],
    );
    for (const po of pos) {
      const items = await sql<Record<string, unknown>>(
        `select poi.*, oi.customer_price, oi.brand as order_brand, oi.line_no as order_line
         from purchase_order_items poi
         left join order_items oi on oi.id = poi.order_item_id
         where poi.po_id=$1`,
        [po.id],
      );
      if (items.length === 0) continue;
      const signed = po.status === "已签收" || po.status === "已完成";
      const note = await sqlOne<{ id: number }>(
        `insert into delivery_notes
          (dn_no, sales_order_id, supplier_id, status, delivery_mode, tracking_no, delivery_date, receiver, sign_date, sign_notes)
         values ($1,$2,$3,$4,$5,$6,$7,'', $8, $9) returning id`,
        [
          `SH-LEGACY-${po.id}`,
          order.id,
          po.supplier_id,
          signed ? "已签收" : "送货中",
          po.delivery_mode,
          po.tracking_no,
          po.delivery_date,
          signed ? po.delivery_date : null,
          po.acceptance_notes ?? "",
        ],
      );
      if (!note) continue;
      for (const item of items) {
        await sql(
          `insert into delivery_note_items
            (delivery_note_id, order_item_id, quote_item_id, purchase_order_item_id, line_no, product_name, brand, spec, unit, quantity, customer_price)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            note.id,
            item.order_item_id,
            item.quote_item_id,
            item.id,
            item.order_line || item.line_no || "",
            item.product_name,
            item.order_brand || item.brand || "",
            item.spec,
            item.unit,
            item.quantity,
            item.customer_price ?? 0,
          ],
        );
      }
    }
  }
}

async function insertPo(
  poNo: string,
  salesOrderId: number,
  supplierId: number,
  freight: number,
  misc: number,
): Promise<number> {
  const row = await sqlOne<{ id: number }>(
    `insert into purchase_orders (po_no, sales_order_id, quote_id, supplier_id, status, freight_cost, misc_cost)
     values ($1,$2,null,$3,'已下单',$4,$5) returning id`,
    [poNo, salesOrderId, supplierId, freight, misc],
  );
  if (!row) throw new Error("演示采购单写入失败");
  return row.id;
}

async function insertDelivery(input: {
  dnNo: string;
  salesOrderId: number;
  supplierId: number;
  status: string;
  mode: string;
  tracking: string;
  date: string;
  signDate: string | null;
  receiver: string;
  lines: Array<{ index: number; qty: number }>;
  itemIds: number[];
  poItemIds: number[];
}): Promise<void> {
  const note = await sqlOne<{ id: number }>(
    `insert into delivery_notes
      (dn_no, sales_order_id, supplier_id, status, delivery_mode, tracking_no, delivery_date, receiver, sign_date, sign_notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [
      input.dnNo,
      input.salesOrderId,
      input.supplierId,
      input.status,
      input.mode,
      input.tracking,
      input.date,
      input.receiver,
      input.signDate,
      input.status === "已签收" ? "数量核对无误" : "",
    ],
  );
  if (!note) return;
  for (const line of input.lines) {
    const row = CATALOG[line.index];
    const customerPrice = round2(row[5] * 1.28);
    await sql(
      `insert into delivery_note_items
        (delivery_note_id, order_item_id, purchase_order_item_id, line_no, product_name, brand, spec, unit, quantity, customer_price)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [note.id, input.itemIds[line.index], input.poItemIds[line.index] || null, String(line.index + 1), row[0], row[1], row[2], row[3], line.qty, customerPrice],
    );
  }
}
