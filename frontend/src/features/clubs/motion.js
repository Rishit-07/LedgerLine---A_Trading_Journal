// Short accent transitions use the app's existing Motion runtime. Content never starts hidden.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let motion;
export async function playClubReveal(elements) {
  if (reduced()) return;
  const nodes = [...elements].filter(Boolean).slice(0, 3);
  if (!nodes.length) return;
  try {
    motion ??= import('motion/mini');
    const { animate } = await motion;
    if (reduced()) return;
    nodes.forEach((node, index) => {
      if (!node.isConnected || node.closest('[hidden]') || (node instanceof HTMLDialogElement && !node.open)) return;
      animate(node, { opacity: [.84, 1], translate: ['0 6px', '0 0px'] },
        { duration: .24, delay: index * .04, ease: [.22, .72, .32, 1] });
    });
  } catch {
    // If the animation chunk is unavailable, the view and controls remain usable.
  }
}

export function watchClubViews(page, signal, suppressFirst = false) {
  const views = [...page.querySelectorAll('[data-club-home], [data-directory], [data-room], [data-create]')];
  let before;
  const update = () => {
    const view = views.find(element => !element.hidden);
    if (!view || before === view) return;
    const first = !before;
    before = view;
    if (first && suppressFirst) return;
    const sections = [...view.children];
    void playClubReveal(sections.length ? sections : [view]);
  };
  const watch = new MutationObserver(update);
  for (const view of views) watch.observe(view, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('pagehide', () => watch.disconnect(), { once: true, signal });
  signal?.addEventListener('abort', () => watch.disconnect(), { once: true });
  update();
}
