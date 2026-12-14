async function request(path, { method = 'GET', body, form } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: form ? undefined : body ? { 'Content-Type': 'application/json' } : undefined,
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.code === 'UNAUTHENTICATED') window.dispatchEvent(new Event('auth:expired'));
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    err.field = data.field;
    throw err;
  }
  return data;
}

export const api = {
  // auth & account
  me: () => request('/auth/me'),
  signup: (payload) => request('/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  updateMe: (patch) => request('/me', { method: 'PATCH', body: patch }),
  changePassword: (payload) => request('/me/password', { method: 'POST', body: payload }),
  deleteAccount: (password) => request('/me', { method: 'DELETE', body: { password } }),
  stats: () => request('/me/stats'),
  // platform
  roles: () => request('/roles'),
  llmStatus: () => request('/llm/status'),
  resetLlm: () => request('/llm/reset', { method: 'POST' }),
  parseResumeFile: (file) => {
    const form = new FormData();
    form.append('resume', file);
    return request('/resume', { method: 'POST', form });
  },
  parseResumeText: (text) => request('/resume', { method: 'POST', body: { text } }),
  sessions: () => request('/sessions'),
  createSession: (payload) => request('/sessions', { method: 'POST', body: payload }),
  session: (id) => request(`/sessions/${id}`),
  deleteSession: (id) => request(`/sessions/${id}`, { method: 'DELETE' }),
  answer: (id, payload) => request(`/sessions/${id}/answer`, { method: 'POST', body: payload }),
  skipQuestion: (id) => request(`/sessions/${id}/skip-question`, { method: 'POST' }),
  skipRound: (id) => request(`/sessions/${id}/skip-round`, { method: 'POST' }),
  end: (id) => request(`/sessions/${id}/end`, { method: 'POST' }),
  pause: (id) => request(`/sessions/${id}/pause`, { method: 'POST' }),
  resume: (id) => request(`/sessions/${id}/resume`, { method: 'POST' }),
  report: (id, refresh) => request(`/sessions/${id}/report${refresh ? '?refresh=1' : ''}`),
  // workbooks
  workbooks: () => request('/workbooks'),
  workbook: (id) => request(`/workbooks/${id}`),
  createWorkbook: (payload) => request('/workbooks', { method: 'POST', body: payload }),
  updateWorkbook: (id, patch) => request(`/workbooks/${id}`, { method: 'PATCH', body: patch }),
  deleteWorkbook: (id) => request(`/workbooks/${id}`, { method: 'DELETE' }),
  removeFromWorkbook: (id, questionId) => request(`/workbooks/${id}/questions/${questionId}`, { method: 'DELETE' }),
  savedQuestions: () => request('/questions'),
  updateQuestion: (id, patch) => request(`/questions/${id}`, { method: 'PATCH', body: patch }),
  unsaveQuestion: (id) => request(`/questions/${id}`, { method: 'DELETE' }),
  reviewQuestion: (id, result) => request(`/questions/${id}/review`, { method: 'POST', body: { result } }),
  sessionSaved: (id) => request(`/sessions/${id}/saved`),
  setSaved: (id, payload) => request(`/sessions/${id}/saved`, { method: 'PUT', body: payload }),
  // peer interviews (the queue and room are event streams: see lib/peer.js)
  peerSessions: () => request('/peer/sessions'),
  peerSession: (id) => request(`/peer/sessions/${id}`),
  peerIce: () => request('/peer/ice'),
  peerSignal: (id, payload) => request(`/peer/sessions/${id}/signal`, { method: 'POST', body: payload }),
  peerReady: (id) => request(`/peer/sessions/${id}/ready`, { method: 'POST' }),
  peerFinishHalf: (id) => request(`/peer/sessions/${id}/finish-half`, { method: 'POST' }),
  peerLeave: (id) => request(`/peer/sessions/${id}/leave`, { method: 'POST' }),
  peerReport: (id, reason) => request(`/peer/sessions/${id}/report`, { method: 'POST', body: { reason } }),
  peerAsk: (id, qid) => request(`/peer/sessions/${id}/questions/${qid}/ask`, { method: 'POST' }),
  peerMark: (id, qid, patch) => request(`/peer/sessions/${id}/questions/${qid}/mark`, { method: 'PUT', body: patch }),
};
