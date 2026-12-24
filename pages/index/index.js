const store = require('../../utils/store');
const ai = require('../../utils/ai');
const util = require('../../utils/util');
const { DIRECTIONS } = require('../../utils/skills');

function greet() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 9) return '早上好';
  if (h < 12) return '上午好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

Page({
  data: {
    user: null,
    avatar: '',
    role: 'student',
    roleLabel: '',
    greeting: '',
    dateText: '',
    // 学生
    target: null,
    hasTarget: false,
    hasSkills: false,
    directions: DIRECTIONS,
    recommended: [],
    recentInterview: null,
    profilePct: 0,
    profileTip: '',
    nextTask: null,
    statSkills: 0,
    statProjects: 0,
    statResumes: 0,
    // 教师
    classStats: null,
    topGaps: [],
    studentRows: [],
    // 企业
    entStats: null,
    candidates: [],
    focusJobTitle: ''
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
      if (!user) wx.showToast({ title: '加载失败，请检查网络后重试', icon: 'none' });
    }
    if (!user) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    const base = {
      user,
      avatar: user.avatar || (user.name || '?').slice(0, 1),
      role: user.role,
      roleLabel: util.roleLabel(user.role),
      greeting: greet(),
      dateText: util.formatDate(Date.now())
    };
    if (user.role === 'student') {
      this.setData(Object.assign(base, this.buildStudent(user)));
    } else if (user.role === 'teacher') {
      this.setData(Object.assign(base, this.buildTeacher(user)));
    } else {
      this.setData(Object.assign(base, this.buildEnterprise(user)));
    }
  },

  buildStudent(user) {
    const jobs = store.listJobs();
    const resumes = store.listResumes(user.id);
    const interviews = store.listInterviews(user.id);
    const hasSkills = (user.skills || []).length > 0;
    let target = null;
    if (user.targetJobId) target = jobs.find((j) => j.id === user.targetJobId) || null;
    if (!target && user.targetJobTitle) target = jobs.find((j) => j.title === user.targetJobTitle) || null;

    let targetVm = null;
    let nextTask = null;
    if (target) {
      const m = ai.matchScore(user, target);
      const gap = ai.buildGapPlan(user, target);
      targetVm = {
        id: target.id,
        title: target.title,
        company: target.company,
        city: target.city,
        salary: target.salary,
        score: m.score,
        level: util.scoreLevel(m.score),
        cls: util.scoreClass(m.score),
        matchedCount: m.matched.length,
        total: m.total,
        missing: m.missing.slice(0, 3).map((x) => x.name),
        gapCount: m.missing.length + m.weak.length
      };
      if (gap.items.length) {
        nextTask = { name: gap.items[0].name, action: gap.items[0].action, priority: gap.items[0].priority };
      }
    }

    const scored = jobs.map((j) => {
      const m = ai.matchScore(user, j);
      const score = hasSkills ? m.score : 0;
      return {
        id: j.id,
        title: j.title,
        company: j.company,
        city: j.city,
        salary: j.salary,
        type: j.type,
        score,
        hasScore: hasSkills,
        level: hasSkills ? util.scoreLevel(score) : j.type,
        cls: hasSkills ? util.scoreClass(score) : 'muted',
        skills: j.skills.slice(0, 3).map((s) => s.name)
      };
    }).sort((a, b) => b.score - a.score);

    const last = interviews[0] || null;
    const recentInterview = last ? {
      id: last.id,
      jobTitle: last.jobTitle,
      score: last.score || 0,
      level: (last.summary && last.summary.level) || '已完成',
      date: util.formatDate(last.createdAt),
      roundText: Number(last.round) === 2 ? '二面 · 综合面' : '一面 · 专业面'
    } : null;

    let pct = 0;
    const missingSteps = [];
    if (hasSkills) pct += 30; else missingSteps.push('完成技能自评');
    if ((user.projects || []).length) pct += 20; else missingSteps.push('添加项目经历');
    if (target) pct += 20; else missingSteps.push('设定目标岗位');
    if (user.phone && user.email) pct += 10; else missingSteps.push('补全联系方式');
    if (resumes.length) pct += 10; else missingSteps.push('生成第一份简历');
    if (interviews.length) pct += 10; else missingSteps.push('完成一次模拟面试');
    let profileTip = '档案已完善，可以随时开始面试练习';
    if (missingSteps.length) profileTip = '下一步：' + missingSteps[0];

    return {
      target: targetVm,
      hasTarget: !!targetVm,
      hasSkills,
      recommended: scored.slice(0, 3),
      recentInterview,
      profilePct: pct,
      profileTip,
      nextTask,
      statSkills: (user.skills || []).length,
      statProjects: (user.projects || []).length,
      statResumes: resumes.length
    };
  },

  buildTeacher() {
    const students = store.listStudents();
    const jobs = store.listJobs();
    const resumes = store.listResumes();
    const interviews = store.listInterviews();
    let matchSum = 0;
    let matchCount = 0;
    const gapCount = {};
    const rows = students.map((s) => {
      const target = jobs.find((j) => j.id === s.targetJobId) || jobs.find((j) => j.title === s.targetJobTitle) || null;
      let score = null;
      let cls = 'muted';
      let level = '探索中';
      if (target) {
        const m = ai.matchScore(s, target);
        score = m.score;
        cls = util.scoreClass(score);
        level = util.scoreLevel(score);
        matchSum += score;
        matchCount += 1;
        m.missing.forEach((x) => { gapCount[x.name] = (gapCount[x.name] || 0) + 1; });
      }
      return {
        id: s.id,
        name: s.name,
        avatar: s.avatar || s.name.slice(0, 1),
        gradeMajor: `${s.grade || ''} · ${s.major || '人工智能'}`,
        targetTitle: target ? target.title : '还在探索方向',
        hasScore: score !== null,
        score: score || 0,
        cls,
        level
      };
    }).sort((a, b) => b.score - a.score);

    const topGaps = Object.keys(gapCount).map((name) => ({ name, count: gapCount[name] }))
      .sort((a, b) => b.count - a.count).slice(0, 5);
    const maxGap = topGaps.length ? topGaps[0].count : 1;
    topGaps.forEach((g) => { g.pct = Math.round((g.count / maxGap) * 100); });

    return {
      classStats: {
        students: students.length,
        jobs: jobs.length,
        resumes: resumes.length,
        interviews: interviews.length,
        avgMatch: matchCount ? Math.round(matchSum / matchCount) : 0
      },
      topGaps,
      studentRows: rows.slice(0, 4)
    };
  },

  buildEnterprise(user) {
    const students = store.listStudents();
    const jobs = store.listJobs();
    const resumes = store.listResumes();
    const myJobs = jobs.filter((j) => j.createdBy === user.id);
    const focus = myJobs[0] || jobs[0] || null;
    let candidates = [];
    if (focus) {
      candidates = students.map((s) => {
        const m = ai.matchScore(s, focus);
        return {
          id: s.id,
          name: s.name,
          avatar: s.avatar || s.name.slice(0, 1),
          gradeMajor: `${s.grade || ''} · ${s.major || '人工智能'}`,
          score: m.score,
          cls: util.scoreClass(m.score),
          level: util.scoreLevel(m.score),
          matched: m.matched.slice(0, 3).map((x) => x.name),
          missing: m.missing.slice(0, 2).map((x) => x.name)
        };
      }).sort((a, b) => b.score - a.score).slice(0, 3);
    }
    return {
      entStats: {
        myJobs: myJobs.length,
        allJobs: jobs.length,
        students: students.length,
        resumes: resumes.length
      },
      candidates,
      focusJobTitle: focus ? focus.title : ''
    };
  },

  goPage(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    if (url.indexOf('/pages/jobs/jobs') === 0 || url.indexOf('/pages/interview/interview') === 0) {
      wx.switchTab({ url });
    } else {
      wx.navigateTo({ url });
    }
  },

  goJob(e) {
    wx.navigateTo({ url: '/pages/job-detail/job-detail?id=' + e.currentTarget.dataset.id });
  }
});
