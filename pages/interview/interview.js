const store = require('../../utils/store');
const util = require('../../utils/util');

const MODES = [
  { key: 'text', icon: '💬', name: '文字面试', desc: '逐题作答，适合随时练习' },
  { key: 'voice', icon: '📞', name: '电话面试', desc: '全屏通话模拟，语音作答' },
  { key: 'video', icon: '📹', name: '视频面试', desc: '开启摄像头，沉浸式体验' }
];

const MODE_LABEL = { text: '文字面试', voice: '电话面试', video: '视频面试' };

Page({
  data: {
    user: null,
    isStudent: false,
    jobOptions: [{ id: '', title: '加载中…', company: '' }],
    pickerIndex: 0,
    round: 1,
    mode: 'text',
    modes: MODES,
    histories: []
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
    this.user = user;
    const jobs = store.listJobs();
    const jobOptions = jobs.map((j) => ({ id: j.id, title: j.title, company: j.company }));
    if (!jobOptions.length) jobOptions.push({ id: '', title: '暂无岗位，请先录入', company: '岗位库为空' });
    let pickerIndex = 0;
    if (user.targetJobId) {
      const idx = jobOptions.findIndex((o) => o.id === user.targetJobId);
      if (idx >= 0) pickerIndex = idx;
    }
    const isStudent = user.role === 'student';
    const list = isStudent ? store.listInterviews(user.id) : store.listInterviews();
    const histories = list.map((it) => ({
      id: it.id,
      jobTitle: it.jobTitle,
      userName: it.userName || '',
      score: it.score || 0,
      level: (it.summary && it.summary.level) || (it.status === 'completed' ? '已完成' : '进行中'),
      roundText: Number(it.round) === 2 ? '二面 · 综合面' : '一面 · 专业面',
      modeText: MODE_LABEL[it.mode] || '文字面试',
      date: util.formatDate(it.createdAt, true),
      cls: util.scoreClass(it.score || 0)
    }));
    this.setData({ user, isStudent, jobOptions, pickerIndex, histories });
  },

  onJobChange(e) {
    this.setData({ pickerIndex: Number(e.detail.value) });
  },

  pickRound(e) {
    this.setData({ round: Number(e.currentTarget.dataset.round) });
  },

  pickMode(e) {
    this.setData({ mode: e.currentTarget.dataset.mode });
  },

  startInterview() {
    const option = this.data.jobOptions[this.data.pickerIndex];
    if (!option) {
      wx.showToast({ title: '暂无可选岗位，请先录入岗位', icon: 'none' });
      return;
    }
    const user = store.getCurrentUser();
    if ((user.skills || []).length === 0) {
      wx.showModal({
        title: '先完善技能档案',
        content: '模拟面试会根据你的简历和岗位要求出题，建议先完成技能自评。仍要继续吗？',
        confirmText: '继续面试',
        cancelText: '去完善',
        success: (res) => {
          if (res.confirm) this.goRoom(option.id);
          else wx.navigateTo({ url: '/pages/skills/skills' });
        }
      });
      return;
    }
    this.goRoom(option.id);
  },

  goRoom(jobId) {
    wx.navigateTo({
      url: `/pages/interview-room/interview-room?jobId=${jobId}&round=${this.data.round}&mode=${this.data.mode}`
    });
  },

  openReport(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/interview-report/interview-report?id=' + id });
  },

  goJobs() {
    wx.switchTab({ url: '/pages/jobs/jobs' });
  }
});
