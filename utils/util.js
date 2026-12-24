function uid(prefix) {
  return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

function formatDate(ts, withTime) {
  if (!ts) return '';
  const d = new Date(ts);
  const date = `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
  if (!withTime) return date;
  return `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return pad(Math.floor(s / 60)) + ':' + pad(s % 60);
}

function roleLabel(role) {
  if (role === 'teacher') return '教师';
  if (role === 'enterprise') return '企业 / 校友';
  return '学生';
}

function scoreLevel(score) {
  if (score >= 80) return '高匹配';
  if (score >= 60) return '较匹配';
  if (score >= 35) return '有潜力';
  return '待提升';
}

function scoreClass(score) {
  if (score >= 80) return 'good';
  if (score >= 60) return 'brand';
  if (score >= 35) return 'warn';
  return 'muted';
}

const GRADE_OPTIONS = ['大一', '大二', '大三', '大四', '研究生', '已毕业'];
const JOB_TYPES = ['实习', '校招', '社招'];

module.exports = {
  uid,
  pad,
  formatDate,
  formatDuration,
  roleLabel,
  scoreLevel,
  scoreClass,
  GRADE_OPTIONS,
  JOB_TYPES
};
