/** Browser bars should follow LedgerLine's actual theme, not a different OS preference. */
export function bindBrowserThemeColor(root, meta) {
  if (!meta) return () => {};
  const sync = () => {
    const color = root.classList.contains('dark') ? meta.dataset.darkColor : meta.dataset.lightColor;
    if (color && meta.content !== color) meta.content = color;
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}
