import {escapeHtml} from '../model.js';

export function helpDot(text){
  const safe=escapeHtml(text);
  return `<span role="button" tabindex="0" class="help-dot" data-tip="${safe}" aria-label="${safe}">?</span>`;
}
