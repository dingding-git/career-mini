const store = require('../../utils/store');
const ai = require('../../utils/ai');
const util = require('../../utils/util');

Page({
  data: {
    user: null,
    isStudent: false,
    jobOptions: [{ id: '', title: '加载中…', company: '' }],
    pickerIndex: 0,
    job: null,
    view: null,
    isTarget: false
  },

  onLoad(options) {
    this.reqJobId = (options && options.jobId) || '';
  },

  async onShow() {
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
    const jobs = store.listJobs();
    const jobOptions = jobs.map((j) => ({ id: j.id, title: j.title, company: j.company }));
    if (!jobOptions.length) jobOptions.push({ id: '', title: '暂无岗位，请先录入', company: '岗位库为空' });
    let pickerIndex = 0;
    const want = this.reqJobId || user.targetJobId;
    if (want) {
      const idx = jobOptions.findIndex((j) => j.id === want);
      if (idx >= 0) pickerIndex = idx;
    }
    this.reqJobId = '';
    this.setData({ user, isStudent: user.role === 'student', jobOptions, pickerIndex });
    this.build();
  },

  build() {
    const user = store.getCurrentUser();
    const option = this.data.jobOptions[this.data.pickerIndex];
    const job = option ? store.getJob(option.id) : null;
    if (!user || !job) {
      this.setData({ job: null, view: null });
      return;
    }
    const plan = ai.buildGapPlan(user, job);
    const m = plan.match;
    const view = {
      jobTitle: job.title,
      company: job.company,
      city: job.city,
      salary: job.salary,
      direction: job.direction,
      score: m.score,
      level: util.scoreLevel(m.score),
      cls: util.scoreClass(m.score),
      matchedCount: m.matched.length,
      total: m.total,
      topMatched: plan.topMatched.map((x) => ({ name: x.name, levelText: x.levelText })),
      items: plan.items.map((it) => ({
        name: it.name,
        levelText: it.levelText,
        needText: it.needText,
        status: it.status,
        priority: it.priority,
        action: it.action,
        cls: it.priority === '高' ? 'danger' : (it.priority === '中' ? 'warn' : 'brand')
      })),
      weeks: plan.weeks,
      projectTip: plan.projectTip
    };
    this.setData({ job, view, isTarget: user.targetJobId === job.id });
  },

  onJobChange(e) {
    this.setData({ pickerIndex: Number(e.detail.value) });
    this.build();
  },

  async setTarget() {
    const user = store.getCurrentUser();
    const job = this.data.job;
    if (!user || !job) return;
    try {
      await store.updateUser(user.id, { targetJobId: job.id, targetJobTitle: job.title });
      wx.showToast({ title: '已更新目标岗位', icon: 'success' });
      this.build();
    } catch (e) {
      wx.showToast({ title: e.message || '设置失败，请稍后重试', icon: 'none' });
    }
  },

  goResume() {
    wx.navigateTo({ url: '/pages/resume/resume?jobId=' + this.data.job.id + '&auto=1' });
  },

  goInterview() {
    wx.navigateTo({ url: '/pages/interview-room/interview-room?jobId=' + this.data.job.id + '&round=1&mode=text' });
  },

  goSkills() {
    wx.navigateTo({ url: '/pages/skills/skills' });
  }
});
