import { sql, sqlOne } from "./db";

const seedState = globalThis as unknown as { appSeed?: Promise<void> };

export async function ensureSeeded(): Promise<void> {
  seedState.appSeed ??= runSeed().catch((error: unknown) => {
    seedState.appSeed = undefined;
    throw error;
  });
  await seedState.appSeed;
}

async function runSeed(): Promise<void> {
  const { ensureBuiltinColumns, ensureSampleCustomColumns } = await import("./columns");
  const { ensureOrderModel } = await import("./orders");
  await ensureBuiltinColumns();
  await ensureOrderModel();
  const { ensureEtaColumn } = await import("./columns");
  await ensureEtaColumn();
  const { refreshAllOrderStatuses } = await import("./orders");
  await refreshAllOrderStatuses();
  const cleared = await sqlOne<{ value: string }>("select value from app_settings where key = $1", [
    "demo_cleared",
  ]);
  if (cleared?.value === "1") return;
  const existing = await sqlOne<{ n: string }>("select count(*)::text as n from customers");
  if (Number(existing?.n ?? 0) === 0) await seedDemo();
  const { ensureLargeSample } = await import("./seed-large");
  await ensureLargeSample();
  await ensureSampleCustomColumns();
  await ensureEtaColumn();
  await ensureOrderModel();
  await refreshAllOrderStatuses();
  await sql(
    `update payments p
     set sales_order_id = po.sales_order_id,
         supplier_id = po.supplier_id,
         direction = 'payable'
     from purchase_orders po
     where p.purchase_order_id = po.id
       and (p.sales_order_id is null or p.supplier_id is null)`,
  );
}

async function seedDemo(): Promise<void> {
  await sql(
    `insert into customers (id, name, contact, phone, billing_info, notes) values
     (1, '上海申达机电有限公司', '张伟', '13801681200', '税号 91310000MA1K8A21X；开户行 工商银行浦东支行；账号 100123456789', '车间维修配件按订单直发，要求送货当日签收'),
     (2, '杭州西湖建设集团有限公司', '李倩', '13905718826', '税号 91330100MA2B7C33Y；开户行 建设银行西湖支行；账号 330016889900', '项目部集中采购，账期 30 天'),
     (3, '苏州工业园区市政服务中心', '王磊', '13771886601', '税号 12320500MB1D44556Z；开户行 农业银行园区支行；账号 105588776655', '需提供送货签收单，按批次对账')`,
  );
  await sql(
    `insert into suppliers (id, name, categories, contact, phone, payment_terms, notes) values
     (1, '宁波永固五金有限公司', '紧固件、五金工具', '赵强', '13705748810', '货到 15 天付款', '常用膨胀螺栓、镀锌件，可直发工地'),
     (2, '常州华电电缆有限公司', '电缆、电线', '周敏', '13606119920', '预付 30%，余款月结', '国标铜芯电缆，可提供检测报告'),
     (3, '无锡精工轴承商行', '轴承、传动件', '吴芳', '13506187733', '款到发货', 'SKF / HRB 代理，小批量也可发'),
     (4, '上海联创劳保用品有限公司', '劳保、办公耗材', '孙浩', '13901882245', '月结 30 天', '园区项目常用，可按清单配货直发')`,
  );

  await sql(
    `insert into sales_orders (id, order_no, quote_id, customer_id, amount, tax_included, tax_rate, received_amount, invoice_status, project_name, buyer_name, order_date, required_date, notes, status, created_at) values
     (1, 'DD-20261212-001', null, 3, 4035, true, 0.13, 2000, '已开票', '园区冬季劳保及五金补库', '王磊', '2026-12-12', '2026-12-18', '劳保与五金分两家供应商，直发和中转各一批。', '部分送货', '2026-12-12 11:00:00+08'),
     (2, 'DD-20261224-002', null, 1, 0, true, 0.13, 0, '未开票', '机修车间应急配件', '张伟', '2026-12-24', '2026-12-28', '客户已下单，待指定供应商和采购价。', '待送货', '2026-12-24 09:20:00+08'),
     (3, 'DD-20261218-003', null, 2, 49600, true, 0.13, 0, '未开票', '西湖项目部电缆电线采购', '李倩', '2026-12-18', '2026-12-27', '已确认成交价，待指定供应商后安排送货。', '待送货', '2026-12-18 14:10:00+08')`,
  );

  await sql(
    `insert into order_items (id, sales_order_id, line_no, product_name, brand, spec, unit, quantity, selected_supplier_id, purchase_price, customer_price, sort_order) values
     (1, 1, '1', '丁腈劳保手套', '东亚', '均码 浸胶', '双', 200, 4, 3.2, 4.5, 1),
     (2, 1, '2', 'ABS安全帽', '梅思安', '白色 V型', '顶', 80, 4, 18, 26, 2),
     (3, 1, '3', '膨胀螺栓', '东明', 'M10×100 镀锌', '套', 500, 1, 0.85, 1.35, 3),
     (4, 1, '4', '镀锌六角螺栓', '东明', 'M8×40 8.8级', '套', 1000, 1, 0.22, 0.38, 4),
     (5, 2, '1', '角磨机切割片', '东成', '105mm 树脂', '片', 50, null, 0, 3.2, 1),
     (6, 2, '2', '电焊条', '大西洋', 'J422 3.2mm', '公斤', 20, null, 0, 8.5, 2),
     (7, 2, '3', '绝缘胶带', '正泰', '18mm 黑色', '卷', 30, null, 0, 1.8, 3),
     (8, 3, '1', '电力电缆', '华电', 'YJV 3×25+1×16', '米', 800, 2, 42.5, 51, 1),
     (9, 3, '2', '铜芯电线', '华电', 'BV 2.5mm²', '卷', 40, 2, 185, 220, 2)`,
  );
  await sql("update sales_orders set amount = (select coalesce(sum(quantity * customer_price),0) from order_items where sales_order_id = sales_orders.id)");

  await sql(
    `insert into purchase_orders (id, po_no, sales_order_id, quote_id, supplier_id, status, delivery_mode, tracking_no, delivery_date, acceptance_notes, freight_cost, misc_cost, paid_amount, invoice_status, created_at) values
     (1, 'CG-20261212-001', 1, null, 4, '已完成', '供应商直发', 'SF13268899001', '2026-12-16', '数量齐全，包装完好，现场已签收。', 80, 0, 2160, '已收票', '2026-12-12 11:20:00+08'),
     (2, 'CG-20261212-002', 1, null, 1, '部分送货', '中转送货', 'DB88991234002', '2026-12-22', '', 50, 20, 0, '未收票', '2026-12-12 11:20:00+08')`,
  );

  await sql(
    `insert into purchase_order_items (po_id, order_item_id, product_name, brand, spec, unit, quantity, unit_price, amount, line_no) values
     (1, 1, '丁腈劳保手套', '东亚', '均码 浸胶', '双', 200, 3.2, 640, '1'),
     (1, 2, 'ABS安全帽', '梅思安', '白色 V型', '顶', 80, 18, 1440, '2'),
     (2, 3, '膨胀螺栓', '东明', 'M10×100 镀锌', '套', 500, 0.85, 425, '3'),
     (2, 4, '镀锌六角螺栓', '东明', 'M8×40 8.8级', '套', 1000, 0.22, 220, '4')`,
  );

  await sql(
    `insert into delivery_notes (id, dn_no, sales_order_id, supplier_id, status, delivery_mode, tracking_no, delivery_date, driver_contact, receiver, sign_date, sign_notes, created_at) values
     (1, 'SH-20261216-001', 1, 4, '已签收', '供应商直发', 'SF13268899001', '2026-12-16', '刘师傅 13800001111', '王磊', '2026-12-16', '劳保用品数量齐全', '2026-12-16 09:00:00+08'),
     (2, 'SH-20261222-002', 1, 1, '送货中', '中转送货', 'DB88991234002', '2026-12-22', '陈师傅 13900002222', '王磊', null, '', '2026-12-22 08:30:00+08')`,
  );
  await sql(
    `insert into delivery_note_items (delivery_note_id, order_item_id, purchase_order_item_id, line_no, product_name, brand, spec, unit, quantity, customer_price) values
     (1, 1, null, '1', '丁腈劳保手套', '东亚', '均码 浸胶', '双', 200, 4.5),
     (1, 2, null, '2', 'ABS安全帽', '梅思安', '白色 V型', '顶', 80, 26),
     (2, 3, null, '3', '膨胀螺栓', '东明', 'M10×100 镀锌', '套', 200, 1.35)`,
  );

  await sql(
    `insert into receipts (sales_order_id, amount, paid_at, method, notes) values
     (1, 2000, '2026-12-18', '转账', '园区财务首付款')`,
  );
  await sql(
    `insert into payments (purchase_order_id, sales_order_id, supplier_id, direction, amount, paid_at, method, notes) values
     (1, 1, 4, 'payable', 2160, '2026-12-19', '转账', '劳保货款及运费已结清')`,
  );

  await sql(
    `insert into price_history (product_name, spec, unit, supplier_id, supplier_name, purchase_price, customer_price, source_type, source_id, source_no, recorded_at) values
     ('电力电缆', 'YJV 3×25+1×16', '米', 2, '常州华电电缆有限公司', 42.5, 51, '采购', 3, 'DD-20261218-003', '2026-12-18 14:10:00+08'),
     ('铜芯电线', 'BV 2.5mm²', '卷', 2, '常州华电电缆有限公司', 185, 220, '采购', 3, 'DD-20261218-003', '2026-12-18 14:10:00+08'),
     ('丁腈劳保手套', '均码 浸胶', '双', 4, '上海联创劳保用品有限公司', 3.2, 4.5, '采购', 1, 'CG-20261212-001', '2026-12-12 11:20:00+08'),
     ('ABS安全帽', '白色 V型', '顶', 4, '上海联创劳保用品有限公司', 18, 26, '采购', 1, 'CG-20261212-001', '2026-12-12 11:20:00+08'),
     ('膨胀螺栓', 'M10×100 镀锌', '套', 1, '宁波永固五金有限公司', 0.85, 1.35, '采购', 2, 'CG-20261212-002', '2026-12-12 11:20:00+08'),
     ('镀锌六角螺栓', 'M8×40 8.8级', '套', 1, '宁波永固五金有限公司', 0.22, 0.38, '采购', 2, 'CG-20261212-002', '2026-12-12 11:20:00+08'),
     ('深沟球轴承', '6205-2RS', '套', 3, '无锡精工轴承商行', 12.8, 16.5, '历史', 0, '历史采购', '2026-12-05 16:40:00+08'),
     ('深沟球轴承', '6308-2RS', '套', 3, '无锡精工轴承商行', 28, 36, '历史', 0, '历史采购', '2026-12-05 16:40:00+08'),
     ('角磨机切割片', '105mm 树脂', '片', 1, '宁波永固五金有限公司', 2.35, 3.2, '历史', 0, '历史采购', '2026-11-08 10:00:00+08'),
     ('电焊条', 'J422 3.2mm', '公斤', 1, '宁波永固五金有限公司', 6.8, 8.5, '历史', 0, '历史采购', '2026-10-21 10:00:00+08'),
     ('绝缘胶带', '18mm 黑色', '卷', 4, '上海联创劳保用品有限公司', 1.15, 1.8, '历史', 0, '历史采购', '2026-11-16 10:00:00+08'),
     ('丁腈劳保手套', '均码 浸胶', '双', 4, '上海联创劳保用品有限公司', 3.4, 4.6, '历史', 0, '历史采购', '2026-09-12 10:00:00+08')`,
  );

  await sql("select setval('customers_id_seq', (select max(id) from customers))");
  await sql("select setval('suppliers_id_seq', (select max(id) from suppliers))");
  await sql("select setval('sales_orders_id_seq', (select max(id) from sales_orders))");
  await sql("select setval('order_items_id_seq', (select max(id) from order_items))");
  await sql("select setval('purchase_orders_id_seq', (select max(id) from purchase_orders))");
  await sql("select setval('delivery_notes_id_seq', (select max(id) from delivery_notes))");
}
