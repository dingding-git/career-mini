const store = require('../../utils/store');
const ai = require('../../utils/ai');
const util = require('../../utils/util');

Page({
  data: {
    stats: { students: 0, avgMatch: 0, resumes: 0, interviews: 0, targeted: 0 },
    topGaps: [],
    wantTop: [],
    gradeFilters: [],
    gradeFilter: '全部',
    rows: []
  },

  async onShow() {
    try {
      await store.refresh();
    } catch (e) {
      // 使用已有缓存渲染
    }
    if (!store.getCurrentUser()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    this.build();
  },

  build() {
    const students = store.listStudents();
    const jobs = store.listJobs();
    let matchSum = 0;
    let matchCount = 0;
    const gapCount = {};
    const wantCount = {};
    const gradeSet = {};

    const allRows = students.map((s) => {
      const target = jobs.find((j) => j.id === s.targetJobId) || jobs.find((j) => j.title === s.targetJobTitle) || null;
      let score = null;
      let cls = 'muted';
      let level = '探索中';
      let missing = [];
      if (target) {
        const m = ai.matchScore(s, target);
        score = m.score;
        cls = util.scoreClass(score);
        level = util.scoreLevel(score);
        matchSum += score;
        matchCount += 1;
        missing = m.missing.map((x) => x.name);
        missing.forEach((n) => { gapCount[n] = (gapCount[n] || 0) + 1; });
      }
      (s.wants || []).forEach((w) => { wantCount[w] = (wantCount[w] || 0) + 1; });
      if (s.grade) gradeSet[s.grade] = true;
      const resumes = store.listResumes(s.id).length;
      const itvs = store.listInterviews(s.id);
      let best = 0;
      itvs.forEach((it) => { if ((it.score || 0) > best) best = it.score; });
      const skills = (s.skills || []).slice().sort((a, b) => (b.level || 0) - (a.level || 0)).slice(0, 5)
        .map((sk) => ({ name: sk.name, levelText: ai.levelLabel(sk.level || 1) }));
      return {
        id: s.id,
        name: s.name,
        avatar: s.avatar || s.name.slice(0, 1),
        grade: s.grade || '',
        gradeMajor: `${s.grade || ''} · ${s.major || '人工智能'}`,
        targetTitle: target ? target.title : '还在探索方向',
        hasTarget: !!target,
        hasScore: score !== null,
        score: score || 0,
        cls,
        level,
        skills,
        missing: missing.slice(0, 3),
        wants: (s.wants || []).slice(0, 3),
        resumeCount: resumes,
        interviewCount: itvs.length,
        bestInterview: best
      };
    }).sort((a, b) => b.score - a.score);

    const topGaps = Object.keys(gapCount).map((name) => ({ name, count: gapCount[name] }))
      .sort((a, b) => b.count - a.count).slice(0, 6);
    const maxGap = topGaps.length ? topGaps[0].count : 1;
    topGaps.forEach((g) => { g.pct = Math.round((g.count / maxGap) * 100); });

    const wantTop = Object.keys(wantCount).map((name) => ({ name, count: wantCount[name] }))
      .sort((a, b) => b.count - a.count).slice(0, 8);
    const gradeFilters = ['全部'].concat(util.GRADE_OPTIONS.filter((g) => gradeSet[g]));

    this.allRows = allRows;
    this.setData({
      stats: {
        students: students.length,
        avgMatch: matchCount ? Math.round(matchSum / matchCount) : 0,
        resumes: store.listResumes().length,
        interviews: store.listInterviews().length,
        targeted: matchCount
      },
      topGaps,
      wantTop,
      gradeFilters,
      gradeFilter: gradeFilters.indexOf(this.data.gradeFilter) >= 0 ? this.data.gradeFilter : '全部',
      rows: allRows
    });
    this.applyGrade();
  },

  pickGrade(e) {
    this.setData({ gradeFilter: e.currentTarget.dataset.grade });
    this.applyGrade();
  },

  applyGrade() {
    const f = this.data.gradeFilter;
    const rows = f === '全部' ? (this.allRows || []) : (this.allRows || []).filter((r) => r.grade === f);
    this.setData({ rows });
  },

  copyBrief() {
    const s = this.data.stats;
    const lines = [];
    lines.push('【职途AI · 班级学情简报】' + util.formatDate(Date.now()));
    lines.push(`学生总数：${s.students} 人；已设定目标岗位：${s.targeted} 人；平均人岗匹配度：${s.avgMatch}%`);
    lines.push(`累计生成简历：${s.resumes} 份；模拟面试：${s.interviews} 次`);
    lines.push('');
    lines.push('一、班级共性技能缺口（按目标岗位统计）');
    if (this.data.topGaps.length) {
      this.data.topGaps.forEach((g, i) => lines.push(`${i + 1}. ${g.name}：${g.count} 人缺失`));
    } else lines.push('暂无');
    lines.push('');
    lines.push('二、学生想学技能热度');
    if (this.data.wantTop.length) {
      this.data.wantTop.forEach((w, i) => lines.push(`${i + 1}. ${w.name}：${w.count} 人`));
    } else lines.push('暂无');
    lines.push('');
    lines.push('三、学生画像');
    (this.allRows || []).forEach((r, i) => {
      lines.push(`${i + 1}. ${r.name}（${r.grade}，目标：${r.targetTitle}）匹配度 ${r.hasScore ? r.score + '%' : '—'}；简历 ${r.resumeCount} 份；模拟面试 ${r.interviewCount} 次`);
    });
    wx.setClipboardData({
      data: lines.join('\n'),
      success: () => wx.showToast({ title: '学情简报已复制', icon: 'success' })
    });
  },

  goTalent() {
    wx.navigateTo({ url: '/pages/talent/talent' });
  }
});
