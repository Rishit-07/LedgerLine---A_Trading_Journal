/** Match the same navigation to the viewport without hiding a focused link. */
export function resolveNavLayout({ docked, phone, wasOpen, inSidebar, onTrigger }) {
  return {
    open: !docked && (wasOpen || inSidebar),
    destination: !onTrigger ? null : docked ? 'link' : phone ? 'menu' : 'trigger',
  };
}
