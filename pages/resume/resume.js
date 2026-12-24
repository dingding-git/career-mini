const store = require('../../utils/store');
const ai = require('../../utils/ai');
const llm = require('../../utils/llm');
const util = require('../../utils/util');

Page({
  data: {
    user: null,
    isStudent: false,
    jobOptions: [{ id: '', title: '加载中…' }],
    pickerIndex: 0,
    generating: false,
    resumes: [],
    hasTargetJob: false
  },

  onLoad(options) {
    if (options && options.jobId) {
      this.autoJobId = options.jobId;
      this.autoGenerate = options.auto === '1';
    }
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
    const jobs = store.listJobs();
    const jobOptions = [{ id: '', title: '通用简历（不指定岗位）' }].concat(jobs.map((j) => ({ id: j.id, title: j.title })));
    let pickerIndex = 0;
    const targetId = this.autoJobId || user.targetJobId;
    if (targetId) {
      const idx = jobOptions.findIndex((o) => o.id === targetId);
      if (idx >= 0) pickerIndex = idx;
    }
    const isStudent = user.role === 'student';
    const list = isStudent ? store.listResumes(user.id) : store.listResumes();
    const resumes = list.map((r) => ({
      id: r.id,
      title: r.title || (r.jobTitle ? r.jobTitle + ' · 定制简历' : '通用简历'),
      jobTitle: r.jobTitle || '通用简历',
      userName: r.userName || '',
      date: util.formatDate(r.updatedAt || r.createdAt),
      isMine: r.userId === user.id,
      enhanced: !!(r.content && r.content.aiEnhanced)
    }));
    this.setData({
      user,
      isStudent,
      jobOptions,
      pickerIndex,
      resumes,
      hasTargetJob: !!targetId
    });

    if (this.autoGenerate && isStudent) {
      this.autoGenerate = false;
      this.autoJobId = '';
      this.generateResume();
    }
  },

  onJobChange(e) {
    this.setData({ pickerIndex: Number(e.detail.value) });
  },

  async generateResume() {
    const user = store.getCurrentUser();
    if (!user || this.data.generating) return;
    if (!(user.skills || []).length) {
      wx.showModal({
        title: '先完善技能档案',
        content: '还没有技能和项目经历，AI 生成的简历会缺少内容。先去完成技能自评吧。',
        confirmText: '去填写',
        success: (res) => {
          if (res.confirm) wx.navigateTo({ url: '/pages/skills/skills' });
        }
      });
      return;
    }
    this.setData({ generating: true });
    const option = this.data.jobOptions[this.data.pickerIndex];
    const job = option && option.id ? store.getJob(option.id) : null;
    const base = ai.generateResumeContent(user, job);
    let content = base;
    try {
      content = await llm.polishResumeAI(base, user, job);
    } catch (e) {
      content = base;
    }
    const now = Date.now();
    const resume = {
      userId: user.id,
      userName: user.name,
      jobId: job ? job.id : '',
      jobTitle: job ? job.title : '',
      company: job ? job.company : '',
      title: job ? `${job.title} · 定制简历` : '通用简历',
      content,
      createdAt: now,
      updatedAt: now
    };
    try {
      const saved = await store.saveResume(resume);
      this.setData({ generating: false });
      wx.showToast({ title: '简历已生成', icon: 'success' });
      wx.navigateTo({ url: '/pages/resume-view/resume-view?id=' + saved.id });
    } catch (e) {
      this.setData({ generating: false });
      wx.showToast({ title: e.message || '简历保存失败，请稍后重试', icon: 'none' });
    }
  },

  openResume(e) {
    const id = e.currentTarget.dataset.id;
    const edit = e.currentTarget.dataset.edit;
    wx.navigateTo({ url: '/pages/resume-view/resume-view?id=' + id + (edit ? '&edit=1' : '') });
  },

  deleteResume(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除简历',
      content: '删除后无法恢复，确定删除这份简历吗？',
      confirmColor: '#dc2626',
      success: async (res) => {
        if (res.confirm) {
          try {
            await store.deleteResume(id);
            await this.load();
            wx.showToast({ title: '已删除', icon: 'none' });
          } catch (e) {
            wx.showToast({ title: e.message || '删除失败', icon: 'none' });
          }
        }
      }
    });
  },

  goTalent() {
    wx.navigateTo({ url: '/pages/talent/talent' });
  },

  goSkills() {
    wx.navigateTo({ url: '/pages/skills/skills' });
  }
});
