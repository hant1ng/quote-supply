insert into app_settings (key, value) values
  ('company_name', '华东工贸有限公司'),
  ('company_contact', '陈立'),
  ('company_phone', '021-5888-1200'),
  ('company_address', '上海市浦东新区张杨路1888号'),
  ('default_tax_rate', '0.13'),
  ('demo_cleared', '0')
on conflict (key) do nothing;
