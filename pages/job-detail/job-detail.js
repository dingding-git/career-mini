const store = require('../../utils/store');
const ai = require('../../utils/ai');
const util = require('../../utils/util');

const WEIGHT_TEXT = { 3: '核心', 2: '重要', 1: '加分' };

Page({
  data: {
    user: null,
    jobId: '',
    job: null,
    isStudent: false,
    isOwner: false,
    canDelete: false,
    canHide: false,
    isTarget: false,
    match: null,
    skillRows: [],
    topics: [],
    notFound: false
  },

  onLoad(options) {
    this.setData({ jobId: options.id || '' });
  },

  async onShow() {
    await this.load();
  },

  async load() {
    let user = null;
    try {
      user = await store.refresh();
    } catch (e) {
      user = store.getCurrentUser();
    }
    if (!user) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    const job = store.getJob(this.data.jobId);
    if (!job) {
      this.setData({ notFound: true });
      return;
    }
    const isStudent = user.role === 'student';
    const isTarget = !!(user.targetJobId && user.targetJobId === job.id);
    let match = null;
    let skillRows = (job.skills || []).map((s) => ({
      name: s.name,
      weight: s.weight,
      weightText: WEIGHT_TEXT[s.weight] || '加分',
      status: '',
      statusText: '',
      cls: ''
    }));
    if (isStudent) {
      match = ai.matchScore(user, job);
      const statusMap = {};
      match.matched.forEach((m) => { statusMap[m.name] = { status: 'matched', statusText: `已具备 · ${m.levelText}`, cls: 'good' }; });
      match.weak.forEach((m) => { statusMap[m.name] = { status: 'weak', statusText: `待提升 · ${m.levelText}`, cls: 'warn' }; });
      match.missing.forEach((m) => { statusMap[m.name] = { status: 'missing', statusText: '未掌握', cls: 'danger' }; });
      skillRows = skillRows.map((row) => Object.assign(row, statusMap[row.name] || {}));
    }

    this.setData({
      user,
      job,
      isStudent,
      isOwner: job.createdBy === user.id,
      // 岗位录入者可删除；教师与企业可管理岗位库（含预置岗位）；学生可把自己不看的岗位从列表移除
      canDelete: job.createdBy === user.id || user.role === 'teacher' || user.role === 'enterprise',
      canHide: true,
      isTarget,
      match: match ? {
        score: match.score,
        level: util.scoreLevel(match.score),
        cls: util.scoreClass(match.score),
        matchedCount: match.matched.length,
        total: match.total,
        reasons: match.reasons,
        missing: match.missing.slice(0, 4).map((m) => m.name),
        weak: match.weak.slice(0, 4).map((m) => `${m.name}（${m.levelText}）`)
      } : null,
      skillRows,
      topics: job.topics || [],
      notFound: false
    });
  },

  async setTarget() {
    const user = store.getCurrentUser();
    const job = this.data.job;
    if (!user || !job) return;
    if (user.targetJobId === job.id) {
      wx.showToast({ title: '已经是你的目标岗位', icon: 'none' });
      return;
    }
    try {
      await store.updateUser(user.id, { targetJobId: job.id, targetJobTitle: job.title });
      wx.showToast({ title: '已设为求职目标', icon: 'success' });
      await this.load();
    } catch (e) {
      wx.showToast({ title: e.message || '设置失败，请稍后重试', icon: 'none' });
    }
  },

  goResume() {
    const job = this.data.job;
    wx.navigateTo({ url: `/pages/resume/resume?jobId=${job.id}&auto=1` });
  },

  goInterview() {
    const job = this.data.job;
    wx.navigateTo({ url: `/pages/interview-room/interview-room?jobId=${job.id}&round=1&mode=text` });
  },

  goGrowth() {
    const job = this.data.job;
    wx.navigateTo({ url: `/pages/growth/growth?jobId=${job.id}` });
  },

  goTalent() {
    const job = this.data.job;
    wx.navigateTo({ url: `/pages/talent/talent?jobId=${job.id}` });
  },

  removeJob() {
    const job = this.data.job;
    if (!job) return;
    if (this.data.canDelete) {
      const shared = job.source === '岗位库精选';
      wx.showModal({
        title: '删除岗位',
        content: shared
          ? `「${job.title}」是岗位库精选岗位，删除后所有用户都将看不到它，确定删除吗？`
          : `确定删除「${job.title}」吗？删除后学生将无法看到该岗位。`,
        confirmColor: '#dc2626',
        success: async (res) => {
          if (res.confirm) {
            try {
              await store.deleteJob(job.id);
              wx.showToast({ title: '已删除', icon: 'success' });
              setTimeout(() => { wx.navigateBack(); }, 400);
            } catch (e) {
              wx.showToast({ title: e.message || '删除失败', icon: 'none' });
            }
          }
        }
      });
      return;
    }
    wx.showModal({
      title: '从我的列表移除',
      content: `将「${job.title}」从你的岗位列表中移除，其他同学和老师仍可看到。之后可在岗位库顶部恢复显示。`,
      confirmColor: '#dc2626',
      confirmText: '移除',
      success: async (res) => {
        if (res.confirm) {
          try {
            await store.hideJob(job.id);
            wx.showToast({ title: '已从我的列表移除', icon: 'success' });
            setTimeout(() => { wx.navigateBack(); }, 400);
          } catch (e) {
            wx.showToast({ title: e.message || '移除失败', icon: 'none' });
          }
        }
      }
    });
  }
});
