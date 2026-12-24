const store = require('../../utils/store');
const ai = require('../../utils/ai');
const util = require('../../utils/util');

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'match', label: '高匹配' },
  { key: '实习', label: '实习' },
  { key: '校招', label: '校招' }
];

Page({
  data: {
    user: null,
    role: 'student',
    isStudent: true,
    hasSkills: false,
    keyword: '',
    filter: 'all',
    filters: FILTERS,
    jobs: [],
    allCount: 0,
    hiddenCount: 0,
    searched: false
  },

  async onShow() {
    await this.refresh();
  },

  async refresh() {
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
    this.setData({
      user,
      role: user.role,
      isStudent: user.role === 'student',
      hasSkills: (user.skills || []).length > 0
    });
    this.applyFilter();
  },

  applyFilter() {
    const { user, keyword, filter, isStudent } = this.data;
    const kw = (keyword || '').trim().toLowerCase();
    const hasSkills = (user.skills || []).length > 0;
    let list = store.listJobs();
    const allCount = list.length;
    if (kw) {
      list = list.filter((j) => {
        const text = `${j.title} ${j.company} ${j.city} ${j.jd} ${(j.skills || []).map((s) => s.name).join(' ')}`.toLowerCase();
        return text.indexOf(kw) >= 0;
      });
    }
    if (filter === '实习' || filter === '校招') {
      list = list.filter((j) => j.type === filter);
    }
    const jobs = list.map((j) => {
      const m = ai.matchScore(user, j);
      const showScore = isStudent && hasSkills;
      return {
        id: j.id,
        title: j.title,
        company: j.company,
        city: j.city,
        salary: j.salary,
        type: j.type,
        summary: j.summary,
        skills: (j.skills || []).slice(0, 4).map((s) => s.name),
        moreSkills: Math.max(0, (j.skills || []).length - 4),
        score: m.score,
        hasScore: showScore,
        level: showScore ? util.scoreLevel(m.score) : '',
        cls: showScore ? util.scoreClass(m.score) : 'muted',
        rawScore: m.score,
        date: util.formatDate(j.createdAt)
      };
    }).sort((a, b) => {
      if (isStudent && hasSkills) return b.rawScore - a.rawScore;
      return 0;
    });
    let finalList = jobs;
    if (filter === 'match') {
      finalList = jobs.filter((j) => j.hasScore && j.rawScore >= 55);
    }
    this.setData({ jobs: finalList, allCount, hiddenCount: ((this.data.user && this.data.user.hiddenJobs) || []).length, searched: !!(kw || filter !== 'all') });
  },

  async restoreJobs() {
    try {
      await store.restoreJobs();
      await this.refresh();
      wx.showToast({ title: '已恢复显示', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: e.message || '恢复失败', icon: 'none' });
    }
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value });
    this.applyFilter();
  },

  clearSearch() {
    this.setData({ keyword: '' });
    this.applyFilter();
  },

  onFilter(e) {
    this.setData({ filter: e.currentTarget.dataset.key });
    this.applyFilter();
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/job-detail/job-detail?id=' + e.currentTarget.dataset.id });
  },

  goAdd() {
    wx.navigateTo({ url: '/pages/job-add/job-add' });
  }
});
