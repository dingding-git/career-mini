const store = require('../../utils/store');
const ai = require('../../utils/ai');
const llm = require('../../utils/llm');
const util = require('../../utils/util');

Page({
  data: {
    resumeId: '',
    resume: null,
    owner: null,
    canEdit: false,
    editing: false,
    view: null,
    editForm: null,
    notFound: false
  },

  onLoad(options) {
    this.setData({ resumeId: options.id || '' });
    this.startEdit = options.edit === '1';
  },

  async onShow() {
    await this.load();
  },

  async load() {
    let me = null;
    try {
      me = await store.refresh();
    } catch (e) {
      me = store.getCurrentUser();
    }
    if (!me) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    const resume = store.getResume(this.data.resumeId);
    if (!resume) {
      this.setData({ notFound: true });
      return;
    }
    const owner = store.findUser(resume.userId) || { name: resume.userName || '同学' };
    const c = resume.content || {};
    const contactText = [c.contact && c.contact.phone, c.contact && c.contact.email].filter(Boolean).join('  |  ');
    const view = {
      name: owner.name || resume.userName || '姓名',
      contactText,
      intent: c.intent || '',
      education: c.education || '',
      skills: (c.skills || []).map((s) => ({ name: s.name, levelText: s.levelText || ai.levelLabel(s.level || 1), relevant: !!s.relevant })),
      projects: c.projects || [],
      awards: c.awards || '',
      summary: c.summary || '',
      jobTitle: resume.jobTitle || '',
      company: resume.company || '',
      enhanced: !!c.aiEnhanced,
      date: util.formatDate(resume.updatedAt || resume.createdAt)
    };
    this.setData({
      resume,
      owner,
      canEdit: resume.userId === me.id,
      view,
      notFound: false
    });
    if (this.startEdit && resume.userId === me.id) {
      this.startEdit = false;
      this.beginEdit();
    }
  },

  beginEdit() {
    const resume = this.data.resume;
    const c = resume.content || {};
    const owner = this.data.owner;
    const profileSkills = (owner.skills || []).map((s) => s.name);
    const included = (c.skills || []).map((s) => s.name);
    const extra = profileSkills.filter((n) => included.indexOf(n) < 0);
    const projects = (c.projects || []).map((p) => ({
      id: p.id || util.uid('p'),
      name: p.name,
      meta: [p.role, p.period].filter(Boolean).join(' · '),
      pointsText: (p.points || []).join('\n'),
      included: true
    }));
    this.setData({
      editing: true,
      editForm: {
        intent: c.intent || '',
        summary: c.summary || '',
        awards: c.awards || '',
        skills: (c.skills || []).map((s) => ({ name: s.name, level: s.level || 2, levelText: s.levelText || ai.levelLabel(s.level || 2) })),
        extra: extra,
        projects
      }
    });
  },

  cancelEdit() {
    this.setData({ editing: false });
  },

  onEditInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['editForm.' + field]: e.detail.value });
  },

  removeEditSkill(e) {
    const name = e.currentTarget.dataset.name;
    const form = this.data.editForm;
    const skill = form.skills.find((s) => s.name === name);
    const skills = form.skills.filter((s) => s.name !== name);
    const extra = skill ? form.extra.concat([name]) : form.extra;
    this.setData({ 'editForm.skills': skills, 'editForm.extra': extra });
  },

  addEditSkill(e) {
    const name = e.currentTarget.dataset.name;
    const form = this.data.editForm;
    const owner = this.data.owner;
    const src = (owner.skills || []).find((s) => s.name === name);
    const level = src ? (src.level || 2) : 2;
    const skills = form.skills.concat([{ name, level, levelText: ai.levelLabel(level) }]);
    const extra = form.extra.filter((n) => n !== name);
    this.setData({ 'editForm.skills': skills, 'editForm.extra': extra });
  },

  onProjectPoints(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const projects = this.data.editForm.projects.map((p, i) => (i === idx ? Object.assign({}, p, { pointsText: e.detail.value }) : p));
    this.setData({ 'editForm.projects': projects });
  },

  toggleProject(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const projects = this.data.editForm.projects.map((p, i) => (i === idx ? Object.assign({}, p, { included: !p.included }) : p));
    this.setData({ 'editForm.projects': projects });
  },

  async saveEdit() {
    const resume = this.data.resume;
    const f = this.data.editForm;
    if (!(f.intent || '').trim()) {
      wx.showToast({ title: '请填写求职意向', icon: 'none' });
      return;
    }
    const content = Object.assign({}, resume.content, {
      intent: f.intent.trim(),
      summary: (f.summary || '').trim(),
      awards: (f.awards || '').trim(),
      skills: f.skills.map((s) => ({ name: s.name, level: s.level, levelText: s.levelText, relevant: true })),
      projects: f.projects.filter((p) => p.included).map((p) => ({
        id: p.id,
        name: p.name,
        role: (p.meta || '').split(' · ')[0] || '',
        period: (p.meta || '').split(' · ')[1] || '',
        skills: [],
        points: (p.pointsText || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 3)
      }))
    });
    const next = Object.assign({}, resume, { content, updatedAt: Date.now() });
    try {
      const saved = await store.saveResume(next);
      this.setData({ editing: false, resume: saved });
      await this.load();
      wx.showToast({ title: '简历已保存', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: e.message || '保存失败，请稍后重试', icon: 'none' });
    }
  },

  copyText() {
    const resume = this.data.resume;
    const owner = this.data.owner;
    const text = ai.resumeToText(owner, resume.content || {});
    wx.setClipboardData({
      data: text,
      success: () => {
        wx.showToast({ title: '简历文本已复制', icon: 'success' });
      }
    });
  },

  regenerate() {
    const resume = this.data.resume;
    const owner = this.data.owner;
    const job = resume.jobId ? store.getJob(resume.jobId) : null;
    wx.showModal({
      title: '重新生成简历',
      content: '将根据最新的技能与项目档案重新生成，当前的手动修改会被覆盖，确定继续吗？',
      success: async (res) => {
        if (!res.confirm) return;
        wx.showToast({ title: 'AI 正在优化简历…', icon: 'none' });
        const base = ai.generateResumeContent(owner, job);
        let content = base;
        try {
          content = await llm.polishResumeAI(base, owner, job);
        } catch (e) {
          content = base;
        }
        const next = Object.assign({}, resume, { content, updatedAt: Date.now() });
        try {
          await store.saveResume(next);
          await this.load();
          wx.showToast({ title: '已重新生成', icon: 'success' });
        } catch (e2) {
          wx.showToast({ title: e2.message || '重新生成失败', icon: 'none' });
        }
      }
    });
  },

  goBackList() {
    wx.navigateBack({
      fail: () => { wx.redirectTo({ url: '/pages/resume/resume' }); }
    });
  }
});
