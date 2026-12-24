const store = require('../../utils/store');
const ai = require('../../utils/ai');
const llm = require('../../utils/llm');
const util = require('../../utils/util');

Page({
  data: {
    jobOptions: [{ id: '', title: '加载中…', company: '' }],
    pickerIndex: 0,
    job: null,
    candidates: [],
    selectedCount: 0,
    allSelected: false,
    hasSkillsCount: 0,
    exporting: false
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
    if (this.reqJobId) {
      const idx = jobOptions.findIndex((j) => j.id === this.reqJobId);
      if (idx >= 0) pickerIndex = idx;
      this.reqJobId = '';
    } else if (user.role === 'enterprise') {
      const mine = jobs.filter((j) => j.createdBy === user.id);
      if (mine.length) {
        const idx = jobOptions.findIndex((j) => j.id === mine[0].id);
        if (idx >= 0) pickerIndex = idx;
      }
    }
    this.setData({ jobOptions, pickerIndex });
    this.build();
  },

  build() {
    const option = this.data.jobOptions[this.data.pickerIndex];
    const job = option ? store.getJob(option.id) : null;
    if (!job) {
      this.setData({ job: null, candidates: [], selectedCount: 0, allSelected: false });
      return;
    }
    const students = store.listStudents();
    const candidates = students.map((s) => {
      const m = ai.matchScore(s, job);
      const resumes = store.listResumes(s.id).filter((r) => r.jobId === job.id);
      return {
        id: s.id,
        name: s.name,
        avatar: s.avatar || s.name.slice(0, 1),
        gradeMajor: `${s.grade || ''} · ${s.major || '人工智能'}`,
        targetTitle: s.targetJobTitle || '',
        score: m.score,
        cls: util.scoreClass(m.score),
        level: util.scoreLevel(m.score),
        matched: m.matched.slice(0, 4).map((x) => x.name),
        missing: m.missing.slice(0, 3).map((x) => x.name),
        reasons: m.reasons,
        hasResume: resumes.length > 0,
        selected: false
      };
    }).sort((a, b) => b.score - a.score);
    this.setData({
      job: { id: job.id, title: job.title, company: job.company, city: job.city },
      candidates,
      selectedCount: 0,
      allSelected: false,
      hasSkillsCount: candidates.filter((c) => c.score > 0).length
    });
  },

  onJobChange(e) {
    this.setData({ pickerIndex: Number(e.detail.value) });
    this.build();
  },

  toggleCandidate(e) {
    const id = e.currentTarget.dataset.id;
    const candidates = this.data.candidates.map((c) => (c.id === id ? Object.assign({}, c, { selected: !c.selected }) : c));
    this.syncSelection(candidates);
  },

  toggleAll() {
    const next = !this.data.allSelected;
    const candidates = this.data.candidates.map((c) => Object.assign({}, c, { selected: next }));
    this.syncSelection(candidates);
  },

  syncSelection(candidates) {
    const selectedCount = candidates.filter((c) => c.selected).length;
    this.setData({
      candidates,
      selectedCount,
      allSelected: candidates.length > 0 && selectedCount === candidates.length
    });
  },

  async ensureResume(studentId, job, useLLM) {
    const student = store.findUser(studentId);
    if (!student) return null;
    const existing = store.listResumes(studentId).find((r) => r.jobId === job.id);
    if (existing) return { resume: existing, created: false, student };
    const now = Date.now();
    const base = ai.generateResumeContent(student, job);
    let content = base;
    if (useLLM) {
      try {
        content = await llm.polishResumeAI(base, student, job);
      } catch (e) {
        content = base;
      }
    }
    const resume = {
      userId: student.id,
      userName: student.name,
      jobId: job.id,
      jobTitle: job.title,
      company: job.company,
      title: `${job.title} · 定制简历`,
      content,
      createdAt: now,
      updatedAt: now
    };
    const saved = await store.saveResume(resume);
    return { resume: saved, created: true, student };
  },

  async generateOne(e) {
    const id = e.currentTarget.dataset.id;
    const job = store.getJob(this.data.job.id);
    if (!job) return;
    try {
      const result = await this.ensureResume(id, job, true);
      if (!result) return;
      if (result.created) wx.showToast({ title: '已生成定制简历', icon: 'success' });
      wx.navigateTo({ url: '/pages/resume-view/resume-view?id=' + result.resume.id });
    } catch (err) {
      wx.showToast({ title: err.message || '生成失败，请稍后重试', icon: 'none' });
    }
  },

  async exportSelected() {
    if (this.data.exporting) return;
    const selected = this.data.candidates.filter((c) => c.selected);
    if (!selected.length) {
      wx.showToast({ title: '请先勾选要推荐的学生', icon: 'none' });
      return;
    }
    const job = store.getJob(this.data.job.id);
    if (!job) return;
    this.setData({ exporting: true });
    wx.showLoading({ title: '正在生成定制简历', mask: true });
    try {
      const chunks = [];
      let created = 0;
      for (let i = 0; i < selected.length; i += 1) {
        const c = selected[i];
        // 批量导出使用本地规则快速生成，单份查看时再由大模型润色
        // eslint-disable-next-line no-await-in-loop
        const result = await this.ensureResume(c.id, job, false);
        if (!result) continue;
        if (result.created) created += 1;
        chunks.push(ai.resumeToText(result.student, result.resume.content || {}));
      }
      const text = `【${job.title} · ${job.company}】推荐学生定制简历（共 ${selected.length} 份）\n\n` + chunks.join('\n\n────────────────────\n\n');
      wx.hideLoading();
      this.setData({ exporting: false });
      wx.setClipboardData({
        data: text,
        success: () => {
          this.build();
          wx.showModal({
            title: '批量导出完成',
            content: `已生成并复制 ${selected.length} 份定制简历${created ? `（其中新生成 ${created} 份，已存入学生简历库）` : ''}。粘贴到 Word 或企业微信即可批量发送。`,
            showCancel: false,
            confirmText: '知道了'
          });
        }
      });
    } catch (e) {
      wx.hideLoading();
      this.setData({ exporting: false });
      wx.showToast({ title: e.message || '导出失败，请稍后重试', icon: 'none' });
    }
  }
});
