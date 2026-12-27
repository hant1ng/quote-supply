export function scrollToInvalid(selector = "[aria-invalid='true']") {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) return;
  node.scrollIntoView({ behavior: "smooth", block: "center" });
  if (typeof node.focus === "function") node.focus();
}

export function requiredToast(fields: string[]) {
  return `请先填写必填项：${fields.join("、")}`;
}
