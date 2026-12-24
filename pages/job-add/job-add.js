const store = require('../../utils/store');
const ai = require('../../utils/ai');
const llm = require('../../utils/llm');
const util = require('../../utils/util');
const { SKILL_MAP } = require('../../utils/skills');

const WEIGHT_TEXT = { 3: '核心', 2: '重要', 1: '加分' };

const SAMPLE = {
  title: 'AI 应用开发实习生',
  company: '星河智能科技',
  city: '杭州',
  salary: '200-300元/天',
  jd: '岗位职责：\n1. 负责基于大模型的应用开发，参与 RAG 知识库问答系统的设计与优化；\n2. 参与 Prompt 工程设计与效果评估，使用 Python 完成数据处理；\n3. 配合团队完成接口开发、联调与文档写作。\n任职要求：\n1. 熟悉 Python，了解大模型和 RAG 基本流程；\n2. 熟悉 Git 与 Linux 常用命令，具备良好的沟通表达和团队协作能力；\n3. 有机器学习或深度学习项目经历优先。'
};

Page({
  data: {
    form: {
      title: '',
      company: '',
      city: '',
      salary: '',
      typeIndex: 0,
      jd: ''
    },
    typeOptions: util.JOB_TYPES,
    analyzing: false,
    analyzed: false,
    analysis: null,
    skillRows: [],
    newSkill: '',
    error: '',
    saving: false,
    aiBadge: '',
    editingSummary: false,
    summaryDraft: '',
    editingResp: false,
    respDraft: ''
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['form.' + field]: e.detail.value, error: '' });
  },

  onTypeChange(e) {
    this.setData({ 'form.typeIndex': Number(e.detail.value) });
  },

  fillSample() {
    this.setData({
      form: Object.assign({}, SAMPLE, { typeIndex: 0 }),
      error: '',
      analyzed: false,
      analysis: null,
      skillRows: []
    });
    wx.showToast({ title: '已填入示例，可直接分析', icon: 'none' });
  },

  async runAnalyze() {
    const f = this.data.form;
    if (!(f.title || '').trim()) {
      this.setData({ error: '请先填写岗位名称' });
      return;
    }
    if ((f.jd || '').trim().length < 20) {
      this.setData({ error: '岗位描述太短，至少写 20 个字，方便 AI 识别技能要求' });
      return;
    }
    if (this.data.analyzing) return;
    this.setData({ analyzing: true, error: '' });
    const title = f.title.trim();
    const jd = f.jd.trim();
    const local = ai.analyzeJob(jd, title);
    let analysis = local;
    let aiBadge = 'AI 生成 · 可编辑';
    try {
      analysis = await llm.analyzeJobAI(title, jd, local);
      aiBadge = '大模型解析 · 可编辑';
    } catch (e) {
      analysis = local;
      aiBadge = '本地规则引擎 · 可编辑';
    }
    const skillRows = (analysis.skills || []).map((s) => ({
      name: s.name,
      weight: s.weight,
      weightText: WEIGHT_TEXT[s.weight] || '加分',
      cat: s.cat
    }));
    this.setData({
      analyzing: false,
      analyzed: true,
      analysis,
      skillRows,
      aiBadge
    });
    if (!skillRows.length) {
      wx.showToast({ title: '未识别到技能，可手动添加', icon: 'none' });
    }
  },

  removeSkill(e) {
    const name = e.currentTarget.dataset.name;
    const skillRows = this.data.skillRows.filter((s) => s.name !== name);
    this.setData({ skillRows });
  },

  // 点击权重标签循环切换：加分(1) → 重要(2) → 核心(3) → 加分(1)
  toggleWeight(e) {
    const name = e.currentTarget.dataset.name;
    const next = { 1: 2, 2: 3, 3: 1 };
    const skillRows = this.data.skillRows.map((s) => {
      if (s.name !== name) return s;
      const w = next[s.weight] || 2;
      return Object.assign({}, s, { weight: w, weightText: WEIGHT_TEXT[w] });
    });
    this.setData({ skillRows });
  },

  startEditSummary() {
    this.setData({ editingSummary: true, summaryDraft: (this.data.analysis && this.data.analysis.summary) || '' });
  },

  onSummaryInput(e) {
    this.setData({ summaryDraft: e.detail.value });
  },

  saveSummary() {
    const text = (this.data.summaryDraft || '').trim();
    if (text.length < 5) {
      wx.showToast({ title: '摘要至少写 5 个字', icon: 'none' });
      return;
    }
    const analysis = Object.assign({}, this.data.analysis, { summary: text });
    this.setData({ analysis, editingSummary: false });
    wx.showToast({ title: '摘要已更新', icon: 'none' });
  },

  cancelSummary() {
    this.setData({ editingSummary: false });
  },

  startEditResp() {
    const list = (this.data.analysis && this.data.analysis.responsibilities) || [];
    this.setData({ editingResp: true, respDraft: list.join('\n') });
  },

  onRespInput(e) {
    this.setData({ respDraft: e.detail.value });
  },

  saveResp() {
    const lines = (this.data.respDraft || '')
      .split(/\n+/)
      .map((s) => s.replace(/^\s*(\d+[.、)]|[-•])\s*/, '').trim())
      .filter((s) => s.length >= 3)
      .slice(0, 8);
    if (!lines.length) {
      wx.showToast({ title: '至少保留 1 条岗位职责（每条不少于 3 个字）', icon: 'none' });
      return;
    }
    const analysis = Object.assign({}, this.data.analysis, { responsibilities: lines });
    this.setData({ analysis, editingResp: false });
    wx.showToast({ title: '岗位职责已更新', icon: 'none' });
  },

  cancelResp() {
    this.setData({ editingResp: false });
  },

  onNewSkillInput(e) {
    this.setData({ newSkill: e.detail.value });
  },

  addSkill() {
    const name = (this.data.newSkill || '').trim();
    if (!name) return;
    if (name.length > 20) {
      wx.showToast({ title: '技能名称不超过 20 个字', icon: 'none' });
      return;
    }
    if (this.data.skillRows.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      wx.showToast({ title: '该技能已存在', icon: 'none' });
      return;
    }
    const info = SKILL_MAP[name];
    const skillRows = this.data.skillRows.concat([{
      name,
      weight: 2,
      weightText: '重要',
      cat: info ? info.cat : '其他'
    }]);
    this.setData({ skillRows, newSkill: '' });
  },

  async save() {
    const f = this.data.form;
    if (!(f.title || '').trim() || !(f.company || '').trim()) {
      this.setData({ error: '请填写岗位名称和公司名称' });
      return;
    }
    if (!this.data.analyzed) {
      this.setData({ error: '请先点击「AI 分析岗位需求」，确认技能要求后再保存' });
      return;
    }
    if (!this.data.skillRows.length) {
      this.setData({ error: '至少保留 1 项技能要求' });
      return;
    }
    if (this.data.saving) return;
    this.setData({ saving: true, error: '' });
    const user = store.getCurrentUser();
    const analysis = this.data.analysis;
    const skills = this.data.skillRows.map((s) => ({ name: s.name, weight: s.weight, cat: s.cat }));
    const job = {
      title: f.title.trim(),
      company: f.company.trim(),
      city: (f.city || '').trim() || '不限',
      salary: (f.salary || '').trim() || '面议',
      type: util.JOB_TYPES[f.typeIndex] || '实习',
      jd: f.jd.trim(),
      skills,
      responsibilities: analysis.responsibilities,
      summary: analysis.summary,
      direction: analysis.direction,
      level: analysis.level,
      topics: analysis.topics || [],
      creatorName: user ? user.name : '匿名用户',
      creatorRole: user ? user.role : '',
      source: '用户录入'
    };
    try {
      const saved = await store.addJob(job);
      wx.showToast({ title: '岗位已发布', icon: 'success' });
      setTimeout(() => {
        wx.redirectTo({ url: '/pages/job-detail/job-detail?id=' + saved.id });
      }, 500);
    } catch (e) {
      this.setData({ saving: false, error: e.message || '发布失败，请稍后重试' });
    }
  }
});
