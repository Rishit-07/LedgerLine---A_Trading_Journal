/* Skeleton placeholders shown inside a page while its data loads. The whole-page one lives in index.html. */
const shape = (className) => Object.assign(document.createElement('span'), { className });

const loadingLayouts = {
  calendar: 'calendar', history: 'table', messages: 'chat',
  sizing: 'form', plan: 'form', 'mentor-verification': 'form', 'mentor/join': 'form',
  people: 'list', clubs: 'list', spaces: 'list', tickets: 'list', notifications: 'list', mentorship: 'list',
};

export const workspaceSkeletonKind = (mode) => loadingLayouts[mode] ?? 'cards';

const line = (size = '') => shape('skel-line' + (size ? ' skel-line--' + size : ''));
const group = (className, ...children) => {
  const item = document.createElement('div');
  item.className = className;
  item.append(...children);
  return item;
};
const repeat = (length, build) => Array.from({length}, build);
const listRow = () => group('skel-row', shape('skel-circle'), group('skel-stack',line(),line('short')));

/** Render decorative shapes that approximate the geometry of the content being fetched. */
export function skeleton(kind = 'cards', count = 3) {
  const root = document.createElement('div');
  root.className = 'skel-section';
  root.setAttribute('aria-hidden', 'true');
  root.dataset.skeleton = kind;
  if (kind === 'cards' || kind === 'table' || kind === 'calendar') {
    root.append(group('skel-grid', ...repeat(count, () => shape('skel-block'))));
    if (kind === 'table') {
      root.append(group('skel-panel', line('title'), group('skel-table', ...repeat(5, () =>
        group('skel-table-row', ...repeat(4, () => line()))
      ))));
    } else if (kind === 'calendar') {
      root.append(group('skel-panel', line('title'), group('skel-calendar', ...repeat(35, () => shape('skel')))));
    } else root.append(shape('skel-block'));
  } else if (kind === 'list') {
    root.append(group('skel-panel', ...repeat(count, listRow)));
  } else if (kind === 'chat') {
    root.append(group('skel-chat',
      group('skel-panel skel-chat-list', line('title'), ...repeat(count, listRow)),
      group('skel-panel skel-chat-thread', line('title'), line('mid'), line('short'), shape('skel-block'))
    ));
  } else if (kind === 'form') {
    root.append(group('skel-panel', line('title'), ...repeat(count, () => group('skel-field',
      line('short'), shape('skel skel-input')
    ))));
  } else if (kind === 'chart') {
    root.append(shape('skel-line skel-line--title'), Object.assign(shape('skel-block'), { style: 'min-height:260px' }));
  } else {
    for (let i = 0; i < count; i += 1) root.append(shape(i === count - 1 ? 'skel-line skel-line--mid' : 'skel-line'));
  }
  return root;
}

/** Show a skeleton after `anchor` and return a function that removes it. Safe to call twice. */
export function showSkeleton(anchor, kind, count) {
  const node = skeleton(kind, count);
  anchor.after(node);
  return () => node.remove();
}
