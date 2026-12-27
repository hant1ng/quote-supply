export type Customer = {
  id: number;
  name: string;
  contact: string;
  phone: string;
  billing_info: string;
  notes: string;
};

export type Supplier = {
  id: number;
  name: string;
  categories: string;
  contact: string;
  phone: string;
  payment_terms: string;
  notes: string;
};

export type QuoteBid = {
  id?: number;
  supplier_id: number;
  supplier_name?: string;
  unit_price: number;
  notes: string;
};

export type QuoteColumn = {
  id: number;
  key: string;
  name: string;
  kind: "text" | "number" | "date" | "select";
  options: string[];
  builtin: boolean;
  visible: boolean;
  customer_visible: boolean;
  locked: boolean;
  sort_order: number;
};

export type QuoteItem = {
  id?: number;
  line_no: string;
  product_name: string;
  brand: string;
  spec: string;
  unit: string;
  quantity: number;
  item_notes: string;
  selected_supplier_id: number | null;
  selected_supplier_name?: string;
  purchase_price: number;
  markup_rate: number | null;
  customer_price: number;
  bids: QuoteBid[];
  custom_values?: Record<string, string>;
};

export type OrderItem = {
  id?: number;
  line_no: string;
  product_name: string;
  brand: string;
  spec: string;
  unit: string;
  quantity: number;
  item_notes: string;
  customer_price: number;
  selected_supplier_id: number | null;
  selected_supplier_name?: string;
  purchase_price: number;
  custom_values?: Record<string, string>;
  delivered_qty?: number;
  remaining_qty?: number;
  stock_qty?: number | null;
};

export type Quote = {
  id: number;
  quote_no: string;
  customer_id: number;
  customer_name?: string;
  project_name: string;
  deadline: string | null;
  tax_included: boolean;
  tax_rate: number;
  notes: string;
  status: string;
  created_at: string;
  updated_at: string;
  items?: QuoteItem[];
  sales_order_id?: number | null;
  po_count?: number;
};

export type PurchaseOrderItem = {
  id: number;
  order_item_id?: number | null;
  quote_item_id?: number | null;
  line_no: string;
  product_name: string;
  brand: string;
  spec: string;
  unit: string;
  quantity: number;
  unit_price: number;
  amount: number;
  delivered_qty?: number;
  remaining_qty?: number;
};

export type PurchaseOrder = {
  id: number;
  po_no: string;
  sales_order_id: number;
  quote_id: number | null;
  order_no?: string;
  quote_no?: string;
  supplier_id: number;
  supplier_name?: string;
  customer_name?: string;
  project_name?: string;
  status: string;
  delivery_mode: string;
  tracking_no: string;
  delivery_date: string | null;
  acceptance_notes: string;
  freight_cost: number;
  misc_cost: number;
  paid_amount: number;
  invoice_status: string;
  items_amount: number;
  payable_amount: number;
  created_at: string;
  items?: PurchaseOrderItem[];
};

export type SalesOrder = {
  id: number;
  order_no: string;
  quote_id: number | null;
  quote_no?: string;
  customer_id: number;
  customer_name?: string;
  project_name?: string;
  buyer_name?: string;
  order_date?: string | null;
  match_reasons?: string[];
  required_date?: string | null;
  notes?: string;
  status?: string;
  amount: number;
  tax_included: boolean;
  tax_rate: number;
  received_amount: number;
  invoice_status: string;
  created_at: string;
  items?: OrderItem[];
  pending_purchase_lines?: number;
  purchase_cost?: number;
  freight_misc?: number;
  net_profit?: number;
  net_margin?: number;
  unpaid_receivable?: number;
  unpaid_payable?: number;
  delivered_amount?: number;
  delivered_items?: number;
  remaining_items?: number;
  remaining_qty?: number;
  total_items?: number;
  amount_progress?: number;
};

export type DeliveryNoteItem = {
  id?: number;
  order_item_id?: number | null;
  quote_item_id: number | null;
  purchase_order_item_id: number | null;
  line_no: string;
  product_name: string;
  brand: string;
  spec: string;
  unit: string;
  quantity: number;
  customer_price: number;
  custom_values?: Record<string, string>;
};

export type DeliveryNote = {
  id: number;
  dn_no: string;
  sales_order_id: number;
  order_no?: string;
  supplier_id: number | null;
  supplier_name?: string;
  customer_name?: string;
  project_name?: string;
  buyer_name?: string;
  customer_id?: number;
  match_reasons?: string[];
  status: string;
  delivery_mode: string;
  tracking_no: string;
  delivery_date: string | null;
  driver_contact: string;
  receiver: string;
  sign_date: string | null;
  sign_notes: string;
  created_at: string;
  items?: DeliveryNoteItem[];
};

export type LineProgress = {
  order_item_id: number;
  quote_item_id: number;
  purchase_order_item_id: number | null;
  line_no: string;
  product_name: string;
  brand: string;
  spec: string;
  unit: string;
  ordered: number;
  delivered: number;
  allocated: number;
  remaining: number;
  customer_price: number;
  supplier_id: number | null;
  supplier_name: string;
};

export type SupplierPayable = {
  id: string;
  sales_order_id: number;
  order_no: string;
  buyer_name: string;
  customer_name: string;
  supplier_id: number;
  supplier_name: string;
  order_date: string;
  items_amount: number;
  paid_amount: number;
  unpaid_amount: number;
  invoice_status: string;
};

export type ItemSuggestion = {
  product_name: string;
  spec: string;
  brand: string;
  unit: string;
  customer_price: number;
  purchase_price: number;
  supplier_id: number | null;
  supplier_name: string;
  stock_qty?: number | null;
};

export type InventoryItem = {
  id: number;
  name: string;
  model: string;
  unit: string;
  quantity: number;
  avg_cost: number;
  min_stock: number;
  location: string;
  supplier_id: number | null;
  supplier_name: string;
  notes: string;
  stock_value: number;
  low_stock: boolean;
  updated_at: string;
  created_at: string;
};

export type InventoryMovement = {
  id: number;
  inventory_item_id: number;
  item_name: string;
  item_model: string;
  type: string;
  quantity_delta: number;
  balance_after: number;
  unit_cost: number;
  ref_type: string;
  ref_id: number | null;
  ref_no: string;
  note: string;
  created_at: string;
};

export type ReconcileLine = {
  id: number;
  sales_order_id: number;
  order_date: string;
  order_no: string;
  customer_id: number;
  customer_name: string;
  buyer_name: string;
  supplier_id: number | null;
  supplier_name: string;
  product_name: string;
  spec: string;
  unit: string;
  quantity: number;
  delivered_qty: number;
  unit_price: number;
  amount: number;
  item_notes: string;
  reconciled: boolean;
  reconciled_at: string | null;
};

export type PriceHistory = {
  id: number;
  product_name: string;
  brand?: string;
  spec: string;
  unit: string;
  supplier_id: number | null;
  supplier_name: string;
  purchase_price: number | null;
  customer_price: number | null;
  source_type: string;
  source_no: string;
  recorded_at: string;
};

export type Settings = {
  company_name: string;
  company_contact: string;
  company_phone: string;
  company_address: string;
  default_tax_rate: number;
  demo_cleared: boolean;
};
