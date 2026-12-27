async function exceljs() {
  return (await import("exceljs")).default;
}

export type SheetPreview = {
  headers: string[];
  rows: string[][];
};

export type ColumnMap = {
  line_no: number;
  product_name: number;
  brand: number;
  spec: number;
  unit: number;
  quantity: number;
  item_notes: number;
  unit_price: number;
  customer_price: number;
  purchase_price: number;
  custom?: Record<string, number>;
};

export type ImportedLine = {
  line_no: string;
  product_name: string;
  brand: string;
  spec: string;
  unit: string;
  quantity: number;
  item_notes: string;
  unit_price?: number;
  customer_price?: number;
  purchase_price?: number;
  custom_values?: Record<string, string>;
};

export type ImportResult = {
  items: ImportedLine[];
  warnings: string[];
};

export const IMPORT_ROW_LIMIT = 2000;

const FIELD_ALIASES: Record<Exclude<keyof ColumnMap, "custom">, string[]> = {
  line_no: ["原序号", "序号", "行号", "原表序号", "编号", "sku", "skuid", "行号/skuid"],
  product_name: ["品名", "产品名称", "名称", "物料名称", "商品名称", "货品名称"],
  brand: ["品牌", "厂家", "生产厂家", "牌子"],
  spec: ["规格型号", "规格", "型号", "规格/型号", "型号规格"],
  unit: ["单位", "计量单位"],
  quantity: ["数量", "需求数量", "订货数量", "采购数量"],
  item_notes: ["备注", "说明", "客户备注"],
  unit_price: ["含税单价", "未税单价", "单价", "含税/未税单价"],
  customer_price: ["客户成交单价", "成交单价", "销售单价", "客户单价", "成交价"],
  purchase_price: ["采购单价", "供应商单价", "进价", "底价", "回价"],
};

function normalizeHeader(value: string): string {
  return value.replace(/\s+/g, "").replace(/[()（）]/g, "").trim().toLowerCase();
}

export function detectColumnMap(headers: string[], extra: Array<{ id: number; name: string }> = []): ColumnMap {
  const normalized = headers.map(normalizeHeader);
  const used = new Set<number>();
  const pick = (field: Exclude<keyof ColumnMap, "custom">) => {
    const aliases = FIELD_ALIASES[field].map(normalizeHeader);
    const index = normalized.findIndex((header, i) => !used.has(i) && aliases.includes(header));
    if (index >= 0) used.add(index);
    return index;
  };
  const custom: Record<string, number> = {};
  for (const column of extra) {
    const index = normalized.findIndex((header, i) => !used.has(i) && header === normalizeHeader(column.name));
    custom[String(column.id)] = index;
    if (index >= 0) used.add(index);
  }
  return {
    line_no: pick("line_no"),
    product_name: pick("product_name"),
    brand: pick("brand"),
    spec: pick("spec"),
    unit: pick("unit"),
    quantity: pick("quantity"),
    item_notes: pick("item_notes"),
    unit_price: pick("unit_price"),
    customer_price: pick("customer_price"),
    purchase_price: pick("purchase_price"),
    custom,
  };
}

export function parseDelimitedText(text: string, delimiter?: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const split = delimiter ?? detectDelimiter(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === split) {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (ch === "\n") {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    if (ch === "\r") continue;
    cell += ch;
  }
  if (quoted) throw new Error("CSV 内容有未闭合的引号");
  if (cell || row.length) {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  let commas = 0;
  let tabs = 0;
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === "\t") tabs += 1;
    else if (!quoted && ch === ",") commas += 1;
  }
  if (tabs > 0) return "\t";
  if (commas > 0) return ",";
  return "\t";
}

export function previewTableText(text: string): SheetPreview {
  return splitHeader(parseDelimitedText(text));
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if ("result" in value && value.result != null) return cellText(value.result);
    if ("richText" in value && Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("").trim();
    if ("text" in value && value.text != null) return String(value.text).trim();
    if ("hyperlink" in value) return String(("text" in value ? value.text : "") ?? "").trim();
  }
  return String(value).trim();
}

export async function previewWorkbook(buffer: ArrayBuffer): Promise<SheetPreview> {
  const ExcelJS = await exceljs();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(buffer) as never);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { headers: [], rows: [] };
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values: string[] = [];
    const width = Math.max(row.cellCount, sheet.columnCount);
    for (let index = 1; index <= width; index++) {
      const cell = row.getCell(index);
      const raw = cell.value;
      if (typeof raw === "number" && Number.isFinite(raw)) values.push(String(raw));
      else if (raw && typeof raw === "object" && "result" in raw && typeof raw.result === "number") values.push(String(raw.result));
      else values.push(cellText(raw));
    }
    if (values.some(Boolean)) rows.push(values);
  });
  return splitHeader(rows);
}

function headerScore(row: string[]): number {
  const map = detectColumnMap(row);
  return [map.line_no, map.product_name, map.brand, map.spec, map.unit, map.quantity, map.item_notes, map.unit_price, map.customer_price, map.purchase_price].filter((index) => index >= 0).length;
}

function splitHeader(rows: string[][]): SheetPreview {
  if (rows.length === 0) return { headers: [], rows: [] };
  let best = 0;
  let bestScore = headerScore(rows[0] ?? []);
  const limit = Math.min(rows.length, 20);
  for (let i = 1; i < limit; i++) {
    const score = headerScore(rows[i] ?? []);
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  const preview = bestScore >= 2
    ? { headers: rows[best], rows: rows.slice(best + 1) }
    : {
        headers: Array.from({ length: Math.max(...rows.map((row) => row.length)) }, (_, i) => `第${i + 1}列`),
        rows,
      };
  if (preview.rows.length > IMPORT_ROW_LIMIT) {
    throw new Error(`一次最多导入 ${IMPORT_ROW_LIMIT} 行，当前有 ${preview.rows.length} 行，请拆分后再导入`);
  }
  return preview;
}

export function parseSheetNumber(raw: string): { empty: true } | { empty: false; ok: true; value: number } | { empty: false; ok: false } {
  const text = raw.trim();
  if (!text) return { empty: true };
  const cleaned = text.replace(/[¥￥$€£,\s，]/g, "").replace(/^\((.*)\)$/, "-$1");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return { empty: false, ok: false };
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return { empty: false, ok: false };
  return { empty: false, ok: true, value };
}

export function applyColumnMap(preview: SheetPreview, map: ColumnMap): ImportResult {
  if (preview.rows.length > IMPORT_ROW_LIMIT) {
    throw new Error(`一次最多导入 ${IMPORT_ROW_LIMIT} 行，当前有 ${preview.rows.length} 行，请拆分后再导入`);
  }
  const warnings: string[] = [];
  const items = preview.rows
    .map((row, index) => {
      const readNumber = (field: Exclude<keyof ColumnMap, "custom">, label: string): number | undefined => {
        const column = map[field];
        if (typeof column !== "number" || column < 0) return undefined;
        const parsed = parseSheetNumber(row[column] ?? "");
        if (parsed.empty) return 0;
        if (!parsed.ok) {
          warnings.push(`第 ${index + 1} 行「${label}」无法识别为数字：${row[column]}`);
          return undefined;
        }
        return parsed.value;
      };
      return {
        line_no: map.line_no >= 0 ? row[map.line_no] || String(index + 1) : String(index + 1),
        product_name: map.product_name >= 0 ? row[map.product_name] ?? "" : "",
        brand: map.brand >= 0 ? row[map.brand] ?? "" : "",
        spec: map.spec >= 0 ? row[map.spec] ?? "" : "",
        unit: (map.unit >= 0 ? row[map.unit] : "") || "件",
        quantity: readNumber("quantity", "订货数量") ?? 0,
        item_notes: map.item_notes >= 0 ? row[map.item_notes] ?? "" : "",
        unit_price: readNumber("unit_price", "单价"),
        customer_price: readNumber("customer_price", "客户成交单价"),
        purchase_price: readNumber("purchase_price", "采购单价"),
        custom_values: Object.fromEntries(
          Object.entries(map.custom ?? {})
            .filter(([, column]) => column >= 0)
            .map(([id, column]) => [id, row[column] ?? ""]),
        ),
      };
    })
    .filter((row) => row.product_name);
  if (warnings.length > 0) {
    throw new Error(warnings.slice(0, 8).join("；"));
  }
  return { items, warnings };
}

export function parseTableText(text: string): ImportedLine[] {
  const preview = previewTableText(text);
  return applyColumnMap(preview, detectColumnMap(preview.headers)).items;
}

export async function parseWorkbook(buffer: ArrayBuffer): Promise<ImportedLine[]> {
  const preview = await previewWorkbook(buffer);
  return applyColumnMap(preview, detectColumnMap(preview.headers)).items;
}

async function bookBuffer(
  rows: (string | number)[][],
  sheetName: string,
  formulas?: Array<{ cell: string; f: string; v: number }>,
  widths?: number[],
): Promise<Buffer> {
  const ExcelJS = await exceljs();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  rows.forEach((row, rowIndex) => {
    row.forEach((value, columnIndex) => {
      sheet.getCell(rowIndex + 1, columnIndex + 1).value = value;
    });
  });
  for (const formula of formulas ?? []) {
    sheet.getCell(formula.cell).value = { formula: formula.f, result: formula.v };
  }
  widths?.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function templateWorkbook(): Promise<Buffer> {
  return bookBuffer(
    [
      ["原序号", "品名", "品牌", "规格型号", "单位", "订货数量", "客户成交单价", "备注"],
      ["1", "膨胀螺栓", "东明", "M10×100 镀锌", "套", 500, 1.35, ""],
      ["2", "丁腈劳保手套", "东亚", "均码 浸胶", "双", 200, 4.5, ""],
    ],
    "订单明细",
  );
}

export async function deliveryNoteWorkbook(note: {
  dn_no: string;
  customer_name?: string;
  order_no?: string;
  buyer_name?: string;
  project_name?: string;
  delivery_mode: string;
  tracking_no: string;
  delivery_date: string | null;
  receiver: string;
  items: Array<{ line_no: string; product_name: string; brand: string; spec: string; unit: string; quantity: number; custom_values?: Record<string, string> }>;
}): Promise<Buffer> {
  const customNames = [...new Set(note.items.flatMap((item) => Object.keys(item.custom_values ?? {})))];
  return bookBuffer(
    [
      ["送货单号", note.dn_no],
      ["收货单位", note.customer_name ?? ""],
      ["订单号", note.order_no ?? note.project_name ?? ""],
      ["客户采购", note.buyer_name ?? ""],
      ["送货方式", note.delivery_mode],
      ["运单号", note.tracking_no],
      ["送货日期", note.delivery_date ?? ""],
      ["收货人", note.receiver],
      [],
      ["行号", "品名", "品牌", "规格型号", ...customNames, "单位", "本次数量"],
      ...note.items.map((item) => [item.line_no, item.product_name, item.brand, item.spec, ...customNames.map((name) => item.custom_values?.[name] ?? ""), item.unit, item.quantity]),
    ],
    "送货单",
    undefined,
    [8, 22, 12, 22, 8, 12],
  );
}

export async function purchaseOrderWorkbook(input: {
  po_no: string;
  supplier_name?: string;
  order_no?: string;
  project_name?: string;
  delivery_mode: string;
  items: Array<{ line_no: string; product_name: string; brand: string; spec: string; unit: string; quantity: number; unit_price: number; amount: number; custom?: string[] }>;
  custom_columns?: string[];
  freight_cost: number;
  misc_cost: number;
  payable_amount: number;
}): Promise<Buffer> {
  const customNames = input.custom_columns ?? [];
  const headerRow = 7;
  const firstItem = headerRow + 1;
  const lastItem = headerRow + input.items.length;
  const amountCol = 8 + customNames.length;
  const formulas = input.items.map((item, index) => ({
    cell: `${columnLetter(amountCol)}${firstItem + index}`,
    f: `${columnLetter(amountCol - 2)}${firstItem + index}*${columnLetter(amountCol - 1)}${firstItem + index}`,
    v: item.amount,
  }));
  const totalRow = lastItem + 4;
  if (input.items.length > 0) {
    formulas.push({
      cell: `B${totalRow}`,
      f: `SUM(${columnLetter(amountCol)}${firstItem}:${columnLetter(amountCol)}${lastItem})+B${lastItem + 2}+B${lastItem + 3}`,
      v: input.payable_amount,
    });
  }
  return bookBuffer(
    [
      ["采购单号", input.po_no],
      ["供应商", input.supplier_name ?? ""],
      ["订单号", input.order_no ?? input.project_name ?? ""],
      ["送货方式", input.delivery_mode],
      [],
      ["原序号", "品名", "品牌", "规格型号", ...customNames, "单位", "数量", "采购单价", "采购金额"],
      ...input.items.map((item) => [item.line_no, item.product_name, item.brand, item.spec, ...(item.custom ?? customNames.map(() => "")), item.unit, item.quantity, item.unit_price, item.amount]),
      [],
      ["运费", input.freight_cost],
      ["杂费", input.misc_cost],
      ["应付合计", input.payable_amount],
    ],
    "采购单",
    formulas,
  );
}

function columnLetter(index: number): string {
  let n = index;
  let text = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    text = String.fromCharCode(65 + rem) + text;
    n = Math.floor((n - 1) / 26);
  }
  return text;
}

export async function customerStatementWorkbook(input: {
  customer_name: string;
  rows: Array<{ order_no: string; buyer_name: string; order_date: string; amount: number; delivered_amount: number; received_amount: number; unpaid: number; invoice_status: string }>;
  notes: Array<{ dn_no: string; order_no: string; delivery_date: string; status: string; amount: number }>;
}): Promise<Buffer> {
  return bookBuffer(
    [
      ["客户对账单", input.customer_name],
      [],
      ["订单号", "客户采购", "下单日期", "订单金额", "已送货金额", "已收款", "待收款", "开票状态"],
      ...input.rows.map((row) => [row.order_no, row.buyer_name, row.order_date, row.amount, row.delivered_amount, row.received_amount, row.unpaid, row.invoice_status]),
      [],
      ["已签放送货单", "订单号", "送货日期", "状态", "送货金额"],
      ...input.notes.map((note) => [note.dn_no, note.order_no, note.delivery_date, note.status, note.amount]),
    ],
    "客户对账单",
  );
}

export async function lineStatementWorkbook(input: {
  title: string;
  party_label: string;
  party_name: string;
  range: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  total: Array<string | number>;
}): Promise<Buffer> {
  return bookBuffer(
    [
      [input.title, input.party_name],
      [input.party_label, input.party_name],
      ["日期范围", input.range],
      [],
      input.headers,
      ...input.rows,
      input.total,
    ],
    input.title,
  );
}

export async function supplierStatementWorkbook(input: {
  supplier_name: string;
  rows: Array<{ order_no: string; buyer_name: string; customer_name: string; items_amount: number; paid_amount: number; unpaid: number; invoice_status: string }>;
}): Promise<Buffer> {
  return bookBuffer(
    [
      ["供应商对账单", input.supplier_name],
      [],
      ["订单号", "客户采购", "客户", "采购总额", "已付款", "待付款", "收票状态"],
      ...input.rows.map((row) => [row.order_no, row.buyer_name, row.customer_name, row.items_amount, row.paid_amount, row.unpaid, row.invoice_status]),
    ],
    "供应商对账单",
  );
}
