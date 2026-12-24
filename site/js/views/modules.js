// Module Hub: the landing page.
import { el } from '../dom.js';
import { MODULES, moduleRoute } from '../modules.js';

export const SITE_TITLE = 'Computer Science Year 1 Exam Mocks';
const LINKEDIN = 'https://uk.linkedin.com/in/sheikh-karim-899a35447';

export function moduleHubView() {
  return el('div', { class: 'wrap' },
    el('h1', { class: 'quiz-title hero-title', tabindex: '-1' }, SITE_TITLE),
    el('p', { class: 'byline' }, 'past papers collated and added by Karim'),
    el('div', { class: 'contact' },
      el('span', {}, 'Ask me anything on'),
      el('a', { class: 'linkedin-btn',href: LINKEDIN, target: '_blank', rel: 'noopener noreferrer' }, 'LinkedIn')),
    el('div', { class: 'cards' }, MODULES.map((module) =>
      el('a', { class: 'card module-card', href: moduleRoute(module) }, module.name))));
}
