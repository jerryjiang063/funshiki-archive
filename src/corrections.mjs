export const formName = 'transcript-correction';
export const formPath = '/__forms.html';
export const metadataFields = [
  'submission_key', 'recording_name', 'recording_id', 'line_id',
  'timestamp', 'original_text', 'submitted_at', 'manuscript_version'
];
export const honeypot = 'bot-field';
export const correctionLabel = '发现台词有误？点击此处修改。';

export function correctionEditor(button, record, row, element, mount = button.parentElement) {
  const preview = element('p', row.text, {class: 'correction-original'});
  const suggested = element('textarea', null, {name: 'suggested_text', rows: '4', required: ''});
  suggested.value = row.text;
  const reason = element('textarea', null, {name: 'reason', rows: '2', maxlength: '1000'});
  const submit = element('button', '提交', {type: 'submit', class: 'primary'});
  const cancel = element('button', '取消', {type: 'button'});
  const form = element('form', null, {class: 'correction-editor'});
  const trap = element('input', null, {name: honeypot, hidden: '', tabindex: '-1', autocomplete: 'off'});
  const status = element('div', null, {role: 'status', 'aria-live': 'polite'});
  const label = (title, child) => {
    const node = element('label', title);
    node.append(child);
    return node;
  };
  const actions = element('div', null, {class: 'result-actions'});
  actions.append(submit, cancel);
  form.append(trap, element('strong', '原始台词'), preview, label('建议修改文本', suggested),
    label('修改理由（可选）', reason), actions);
  const editor = element('div', null, {class: 'correction'});
  editor.append(form, status);
  mount.append(editor);
  button.hidden = true;
  suggested.focus({preventScroll: true});
  const submissionKey = crypto.randomUUID();
  cancel.onclick = () => {
    editor.remove();
    button.hidden = false;
    button.focus();
  };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const text = suggested.value.trim();
    if (!text || text === row.text) {
      status.textContent = '请输入与原文不同的修改文本。';
      suggested.focus();
      return;
    }
    const body = new URLSearchParams({
      'form-name': formName,
      [honeypot]: trap.value,
      submission_key: submissionKey,
      recording_name: record.title,
      recording_id: record.id,
      line_id: row.id,
      timestamp: String(row.start),
      original_text: row.text,
      suggested_text: text,
      reason: reason.value.trim(),
      submitted_at: new Date().toISOString(),
      manuscript_version: record.manuscriptVersion
    });
    submit.disabled = cancel.disabled = true;
    suggested.readOnly = reason.readOnly = true;
    status.textContent = '正在提交…';
    try {
      const result = await fetch(formPath, {method: 'POST', body});
      if (!result.ok) throw new Error('Submission failed');
      form.remove();
      status.textContent = '感谢您的贡献！您的修改建议已提交，等待审核。';
      status.tabIndex = -1;
      status.focus({preventScroll: true});
    } catch {
      status.textContent = '提交失败，请稍后重试。';
      submit.disabled = cancel.disabled = false;
      suggested.readOnly = reason.readOnly = false;
    }
  });
}
