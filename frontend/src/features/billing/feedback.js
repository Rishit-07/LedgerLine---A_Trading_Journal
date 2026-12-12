const svgNS = 'http://www.w3.org/2000/svg';

export function renderBillingFeedback(target, text = '', tone = 'info') {
  if ((target.dataset.tone ?? 'info') === tone && target.textContent === text) return;
  target.dataset.tone = tone;
  target.replaceChildren();
  if (!text) return;
  if (tone === 'warning') {
    const icon = document.createElementNS(svgNS, 'svg');
    for (const [name, value] of Object.entries({
      viewBox:'0 0 24 24', width:'20', height:'20', fill:'none', stroke:'currentColor',
      'stroke-width':'1.75', 'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':'true',
    })) icon.setAttribute(name, value);
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M10.3 4.5 2.6 18a1.9 1.9 0 0 0 1.7 2.8h15.4a1.9 1.9 0 0 0 1.7-2.8L13.7 4.5a2 2 0 0 0-3.4 0ZM12 9v4m0 3h.01');
    icon.append(path);
    target.append(icon);
  }
  const message = document.createElement('span');
  message.textContent = text;
  target.append(message);
}
