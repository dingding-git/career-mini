// 云端数据层：从云数据库加载数据到内存缓存，页面沿用同步读取接口；写操作走云数据库并在成功后更新缓存
const { cloud } = require('./cloud');

const cache = {
  session: null,
  uid: '',
  currentUser: null,
  users: [],
  jobs: [],
  resumes: [],
  interviews: []
};

function toTs(v, fallback) {
  if (!v) return fallback || Date.now();
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : (fallback || Date.now());
}

function mapProfile(row) {
  const name = row.name || row.owner_name || '同学';
  return {
    id: row.owner_id,
    role: row.role || 'student',
    name,
    avatar: row.avatar || name.slice(0, 1),
    school: row.school || '',
    major: row.major || '',
    grade: row.grade || '',
    company: row.company || '',
    title: row.title || '',
    phone: row.phone || '',
    email: row.email || '',
    bio: row.bio || '',
    targetJobId: row.target_job_id || '',
    targetJobTitle: row.target_job_title || '',
    skills: Array.isArray(row.skills) ? row.skills : [],
    wants: Array.isArray(row.wants) ? row.wants : [],
    projects: Array.isArray(row.projects) ? row.projects : [],
    awards: row.awards || '',
    hiddenJobs: Array.isArray(row.hidden_jobs) ? row.hidden_jobs.map((x) => String(x)) : [],
    createdAt: toTs(row.created_at)
  };
}

function mapJob(row) {
  return {
    id: String(row.id),
    title: row.title || '',
    company: row.company || '',
    city: row.city || '',
    salary: row.salary || '',
    type: row.type || '实习',
    jd: row.jd || '',
    skills: Array.isArray(row.skills) ? row.skills : [],
    responsibilities: Array.isArray(row.responsibilities) ? row.responsibilities : [],
    summary: row.summary || '',
    direction: row.direction || '',
    level: row.level || '',
    topics: Array.isArray(row.topics) ? row.topics : [],
    createdBy: row.owner_id || '',
    creatorName: row.owner_name || '',
    creatorRole: row.creator_role || '',
    source: row.source || '用户录入',
    createdAt: toTs(row.created_at)
  };
}

function mapResume(row) {
  return {
    id: String(row.id),
    userId: row.student_id,
    userName: row.student_name || '',
    jobId: row.job_id ? String(row.job_id) : '',
    jobTitle: row.job_title || '',
    company: row.company || '',
    title: row.title || '',
    content: row.content && typeof row.content === 'object' ? row.content : {},
    createdBy: row.created_by || '',
    createdAt: toTs(row.created_at),
    updatedAt: toTs(row.updated_at, toTs(row.created_at))
  };
}

function mapInterview(row) {
  return {
    id: String(row.id),
    userId: row.student_id,
    userName: row.student_name || '',
    jobId: row.job_id ? String(row.job_id) : '',
    jobTitle: row.job_title || '',
    company: row.company || '',
    round: Number(row.round) === 2 ? 2 : 1,
    mode: row.mode || 'text',
    questions: Array.isArray(row.questions) ? row.questions : [],
    answers: Array.isArray(row.answers) ? row.answers : [],
    summary: row.summary && typeof row.summary === 'object' ? row.summary : {},
    score: Number(row.score) || 0,
    status: row.status || 'completed',
    createdAt: toTs(row.created_at),
    finishedAt: toTs(row.finished_at, toTs(row.created_at))
  };
}

function clearCache() {
  cache.session = null;
  cache.uid = '';
  cache.currentUser = null;
  cache.users = [];
  cache.jobs = [];
  cache.resumes = [];
  cache.interviews = [];
}

function dbError(result, fallback) {
  if (result && result.error) {
    const err = result.error;
    const msg = (err && (err.message || err.details)) || '';
    if (err && err.code === '42501') return new Error('没有权限执行该操作，请确认登录身份');
    if (err && err.code === '23505') return new Error('数据已存在，请勿重复提交');
    return new Error(msg || fallback || '操作失败，请稍后重试');
  }
  return null;
}

// 拉取当前登录用户可见的全部数据到缓存
async function refresh() {
  const sessionRes = await cloud.auth.getSession();
  if (sessionRes.error || !sessionRes.data) {
    clearCache();
    return null;
  }
  const session = sessionRes.data;
  const uid = (session.user && (session.user.id || session.user.uid)) || '';
  const results = await Promise.all([
    cloud.database.from('profiles').select('*').order('created_at', { ascending: true }),
    cloud.database.from('jobs').select('*').order('created_at', { ascending: false }),
    cloud.database.from('resumes').select('*').order('updated_at', { ascending: false }),
    cloud.database.from('interviews').select('*').order('created_at', { ascending: false })
  ]);
  const names = ['profiles', 'jobs', 'resumes', 'interviews'];
  for (let i = 0; i < results.length; i += 1) {
    const err = dbError(results[i], `加载${names[i]}失败`);
    if (err) throw err;
  }
  cache.session = session;
  cache.uid = uid;
  cache.users = (results[0].data || []).map(mapProfile);
  cache.jobs = (results[1].data || []).map(mapJob);
  cache.resumes = (results[2].data || []).map(mapResume);
  cache.interviews = (results[3].data || []).map(mapInterview);
  cache.currentUser = cache.users.find((u) => u.id === uid) || null;
  return cache.currentUser;
}

function getSession() {
  return cache.session;
}

function getCurrentUser() {
  return cache.currentUser;
}

function findUser(id) {
  return cache.users.find((u) => u.id === id) || null;
}

function listStudents() {
  return cache.users.filter((u) => u.role === 'student');
}

function listJobs() {
  const hidden = (cache.currentUser && cache.currentUser.hiddenJobs) || [];
  if (!hidden.length) return cache.jobs.slice();
  return cache.jobs.filter((j) => hidden.indexOf(String(j.id)) < 0);
}

function getJob(id) {
  return cache.jobs.find((j) => String(j.id) === String(id)) || null;
}

// 移除岗位库精选等共享岗位时，仅从当前用户的岗位列表中隐藏，不影响其他用户
async function hideJob(id) {
  const user = cache.currentUser;
  if (!user) throw new Error('请先登录');
  const key = String(id);
  const next = (user.hiddenJobs || []).filter((x) => String(x) !== key).concat([key]);
  await updateUser(user.id, { hiddenJobs: next });
}

async function restoreJobs() {
  const user = cache.currentUser;
  if (!user) throw new Error('请先登录');
  if (!(user.hiddenJobs || []).length) return;
  await updateUser(user.id, { hiddenJobs: [] });
}

function listResumes(userId) {
  const list = userId ? cache.resumes.filter((r) => r.userId === userId) : cache.resumes.slice();
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function getResume(id) {
  return cache.resumes.find((r) => String(r.id) === String(id)) || null;
}

function listInterviews(userId) {
  const list = userId ? cache.interviews.filter((i) => i.userId === userId) : cache.interviews.slice();
  return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function getInterview(id) {
  return cache.interviews.find((i) => String(i.id) === String(id)) || null;
}

// 登录后首次完善身份信息
async function createUser(profile) {
  const row = {
    role: profile.role || 'student',
    name: profile.name,
    owner_name: profile.name,
    avatar: profile.avatar || (profile.name || '?').slice(0, 1),
    school: profile.school || '',
    major: profile.major || '',
    grade: profile.grade || '',
    company: profile.company || '',
    title: profile.title || '',
    phone: profile.phone || '',
    email: profile.email || '',
    bio: profile.bio || '',
    target_job_id: profile.targetJobId || '',
    target_job_title: profile.targetJobTitle || '',
    skills: profile.skills || [],
    wants: profile.wants || [],
    projects: profile.projects || [],
    awards: profile.awards || ''
  };
  const result = await cloud.database.from('profiles').insert(row).select();
  const err = dbError(result, '保存资料失败');
  if (err) throw err;
  const rows = result.data || [];
  if (!rows.length) throw new Error('保存资料失败，请检查登录状态');
  const mapped = mapProfile(rows[0]);
  cache.users = cache.users.filter((u) => u.id !== mapped.id).concat([mapped]);
  cache.uid = mapped.id;
  cache.currentUser = mapped;
  return mapped;
}

// 更新当前登录用户资料（仅本人）
async function updateUser(id, patch) {
  if (cache.uid && id !== cache.uid) throw new Error('只能修改自己的资料');
  const row = {};
  if (patch.name !== undefined) {
    row.name = patch.name;
    row.owner_name = patch.name;
  }
  if (patch.avatar !== undefined) row.avatar = patch.avatar;
  if (patch.school !== undefined) row.school = patch.school;
  if (patch.major !== undefined) row.major = patch.major;
  if (patch.grade !== undefined) row.grade = patch.grade;
  if (patch.company !== undefined) row.company = patch.company;
  if (patch.title !== undefined) row.title = patch.title;
  if (patch.phone !== undefined) row.phone = patch.phone;
  if (patch.email !== undefined) row.email = patch.email;
  if (patch.bio !== undefined) row.bio = patch.bio;
  if (patch.targetJobId !== undefined) row.target_job_id = patch.targetJobId;
  if (patch.targetJobTitle !== undefined) row.target_job_title = patch.targetJobTitle;
  if (patch.skills !== undefined) row.skills = patch.skills;
  if (patch.wants !== undefined) row.wants = patch.wants;
  if (patch.projects !== undefined) row.projects = patch.projects;
  if (patch.awards !== undefined) row.awards = patch.awards;
  if (patch.hiddenJobs !== undefined) row.hidden_jobs = patch.hiddenJobs;
  row.updated_at = new Date().toISOString();
  const result = await cloud.database.from('profiles').update(row).eq('owner_id', id).select();
  const err = dbError(result, '保存失败');
  if (err) throw err;
  const rows = result.data || [];
  if (!rows.length) throw new Error('保存失败，记录不存在或无权修改');
  const mapped = mapProfile(rows[0]);
  cache.users = cache.users.map((u) => (u.id === mapped.id ? mapped : u));
  if (cache.currentUser && cache.currentUser.id === mapped.id) cache.currentUser = mapped;
  return mapped;
}

async function addJob(job) {
  const row = {
    owner_name: job.creatorName || '',
    creator_role: job.creatorRole || '',
    title: job.title,
    company: job.company,
    city: job.city || '',
    salary: job.salary || '',
    type: job.type || '实习',
    jd: job.jd,
    skills: job.skills || [],
    responsibilities: job.responsibilities || [],
    summary: job.summary || '',
    direction: job.direction || '',
    level: job.level || '',
    topics: job.topics || [],
    source: job.source || '用户录入'
  };
  const result = await cloud.database.from('jobs').insert(row).select();
  const err = dbError(result, '发布岗位失败');
  if (err) throw err;
  const rows = result.data || [];
  if (!rows.length) throw new Error('发布失败，请检查登录状态');
  const mapped = mapJob(rows[0]);
  cache.jobs.unshift(mapped);
  return mapped;
}

async function deleteJob(id) {
  const result = await cloud.database.from('jobs').delete().eq('id', id).select();
  const err = dbError(result, '删除岗位失败');
  if (err) throw err;
  if (!(result.data || []).length) throw new Error('删除失败，岗位不存在或无权删除');
  cache.jobs = cache.jobs.filter((j) => String(j.id) !== String(id));
}

async function saveResume(resume) {
  const payload = {
    student_id: resume.userId,
    student_name: resume.userName || '',
    job_id: resume.jobId || '',
    job_title: resume.jobTitle || '',
    company: resume.company || '',
    title: resume.title || '',
    content: resume.content || {},
    updated_at: new Date().toISOString()
  };
  const isUpdate = /^\d+$/.test(String(resume.id || ''));
  let result;
  if (isUpdate) {
    result = await cloud.database.from('resumes').update(payload).eq('id', resume.id).select();
  } else {
    result = await cloud.database.from('resumes').insert(payload).select();
  }
  const err = dbError(result, '保存简历失败');
  if (err) throw err;
  const rows = result.data || [];
  if (!rows.length) throw new Error('保存失败，简历不存在或无权修改');
  const mapped = mapResume(rows[0]);
  if (isUpdate) {
    cache.resumes = cache.resumes.map((r) => (String(r.id) === mapped.id ? mapped : r));
  } else {
    cache.resumes.unshift(mapped);
  }
  return mapped;
}

async function deleteResume(id) {
  const result = await cloud.database.from('resumes').delete().eq('id', id).select();
  const err = dbError(result, '删除简历失败');
  if (err) throw err;
  if (!(result.data || []).length) throw new Error('删除失败，简历不存在或无权删除');
  cache.resumes = cache.resumes.filter((r) => String(r.id) !== String(id));
}

async function saveInterview(itv) {
  const row = {
    student_id: itv.userId,
    student_name: itv.userName || '',
    job_id: itv.jobId || '',
    job_title: itv.jobTitle || '',
    company: itv.company || '',
    round: Number(itv.round) === 2 ? 2 : 1,
    mode: itv.mode || 'text',
    questions: itv.questions || [],
    answers: (itv.answers || []).map((a) => Object.assign({}, a, { audioPath: '' })),
    summary: itv.summary || {},
    score: itv.score || 0,
    status: 'completed',
    finished_at: new Date().toISOString()
  };
  const result = await cloud.database.from('interviews').insert(row).select();
  const err = dbError(result, '保存面试记录失败');
  if (err) throw err;
  const rows = result.data || [];
  if (!rows.length) throw new Error('保存失败，请检查登录状态');
  const mapped = mapInterview(rows[0]);
  cache.interviews.unshift(mapped);
  return mapped;
}

async function signOut() {
  try {
    await cloud.auth.signOut();
  } finally {
    clearCache();
  }
}

module.exports = {
  refresh,
  getSession,
  getCurrentUser,
  findUser,
  listStudents,
  listJobs,
  getJob,
  listResumes,
  getResume,
  listInterviews,
  getInterview,
  createUser,
  updateUser,
  addJob,
  deleteJob,
  hideJob,
  restoreJobs,
  saveResume,
  deleteResume,
  saveInterview,
  signOut
};
