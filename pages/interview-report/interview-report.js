const store = require('../../utils/store');
const util = require('../../utils/util');

const MODE_LABEL = { text: '文字面试', voice: '电话面试', video: '视频面试' };

Page({
  data: {
    exists: false,
    report: null,
    answers: []
  },

  onLoad(options) {
    this.id = options.id || '';
  },

  async onShow() {
    await this.load();
  },

  async load() {
    try {
      await store.refresh();
    } catch (e) {
      // 使用缓存中的面试记录
    }
    const it = store.getInterview(this.id);
    if (!it) {
      this.setData({ exists: false });
      return;
    }
    const qMap = {};
    (it.questions || []).forEach((q) => { qMap[q.id] = q; });
    const answers = (it.answers || []).map((a, i) => {
      const q = qMap[a.qid] || { text: '', type: '' };
      const ev = a.evaluation || {};
      return {
        index: i + 1,
        question: q.text,
        type: q.type || '面试提问',
        answerText: a.text || '（仅语音作答，未填写文字要点）',
        score: a.score || 0,
        cls: util.scoreClass(a.score || 0),
        durationText: a.duration ? `${a.duration} 秒` : '',
        strengths: ev.strengths || [],
        weaknesses: ev.weaknesses || [],
        suggestion: ev.suggestion || '',
        hit: ev.hit || [],
        missing: (ev.missing || []).slice(0, 4),
        recorded: !!a.recorded
      };
    });
    const s = it.summary || {};
    const report = {
      id: it.id,
      userName: it.userName || '',
      jobId: it.jobId || '',
      jobTitle: it.jobTitle || '',
      company: it.company || '',
      roundText: Number(it.round) === 2 ? '二面 · 综合面' : '一面 · 专业面',
      modeText: MODE_LABEL[it.mode] || '文字面试',
      date: util.formatDate(it.createdAt, true),
      score: it.score || 0,
      cls: util.scoreClass(it.score || 0),
      level: s.level || '已完成',
      strengths: s.strengths || [],
      weaknesses: s.weaknesses || [],
      suggestions: s.suggestions || [],
      weakSkills: s.weakSkills || [],
      answeredCount: (it.answers || []).length,
      totalCount: (it.questions || []).length
    };
    this.setData({ exists: true, report, answers });
  },

  againSame() {
    const r = this.data.report;
    const it = store.getInterview(this.id);
    if (!it) return;
    wx.redirectTo({
      url: `/pages/interview-room/interview-room?jobId=${r.jobId}&round=${it.round}&mode=${it.mode}`
    });
  },

  goInterview() {
    wx.switchTab({ url: '/pages/interview/interview' });
  },

  goGrowth() {
    const r = this.data.report;
    wx.navigateTo({ url: '/pages/growth/growth?jobId=' + r.jobId });
  }
});
