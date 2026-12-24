const store = require('../../utils/store');
const util = require('../../utils/util');

Page({
  data: {
    user: null,
    roleLabel: '',
    avatar: '',
    profileLine: '',
    stats: { skills: 0, projects: 0, resumes: 0, interviews: 0 },
    targetText: '',
    menuGroups: [],
    showEdit: false,
    editForm: null,
    gradeOptions: util.GRADE_OPTIONS,
    gradeIndex: 0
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
    const isStudent = user.role === 'student';
    let profileLine = '';
    if (isStudent) profileLine = `${user.school || '本校'} · ${user.major || '人工智能'} · ${user.grade || ''}`;
    else if (user.role === 'teacher') profileLine = `${user.school || '人工智能学院'}`;
    else profileLine = `${user.company || ''} · ${user.title || ''}`;

    let targetText = '';
    if (isStudent) {
      const job = store.getJob(user.targetJobId);
      targetText = job ? `${job.title} · ${job.company}` : (user.targetJobTitle || '尚未设定目标岗位');
    }

    const menuGroups = [];
    if (isStudent) {
      menuGroups.push({
        title: '求职成长',
        items: [
          { key: 'skills', icon: '🎯', text: '技能自评与项目经历', desc: '更新技能等级和项目', url: '/pages/skills/skills' },
          { key: 'resume', icon: '📄', text: '我的简历', desc: 'AI 生成、编辑与导出', url: '/pages/resume/resume' },
          { key: 'growth', icon: '🚀', text: '能力差距与成长路径', desc: '对标目标岗位补齐短板', url: '/pages/growth/growth' },
          { key: 'interview', icon: '🎙️', text: '模拟面试', desc: '文字 / 电话 / 视频面试', url: '/pages/interview/interview', tab: true }
        ]
      });
    } else if (user.role === 'teacher') {
      menuGroups.push({
        title: '教学与就业',
        items: [
          { key: 'class', icon: '📊', text: '班级学情看板', desc: '能力画像与共性技能缺口', url: '/pages/class/class' },
          { key: 'talent', icon: '🤝', text: '人才推荐', desc: '按岗位匹配学生并生成简历', url: '/pages/talent/talent' },
          { key: 'jobadd', icon: '📌', text: '录入岗位需求', desc: 'AI 解析企业技能要求', url: '/pages/job-add/job-add' },
          { key: 'resume', icon: '📄', text: '学生简历库', desc: '查看与导出学生简历', url: '/pages/resume/resume' }
        ]
      });
    } else {
      menuGroups.push({
        title: '招聘与人才',
        items: [
          { key: 'jobadd', icon: '📌', text: '录入人才需求', desc: '发布岗位并自动解析技能', url: '/pages/job-add/job-add' },
          { key: 'talent', icon: '🤝', text: '推荐学生', desc: '匹配度排序 · 定制简历', url: '/pages/talent/talent' },
          { key: 'resume', icon: '📄', text: '学生简历库', desc: '查看学生简历', url: '/pages/resume/resume' }
        ]
      });
    }
    menuGroups.push({
      title: '设置',
      items: [
        { key: 'edit', icon: '✏️', text: '编辑个人资料', desc: '联系方式、求职意向、简介', action: 'edit' },
        { key: 'switch', icon: '🔄', text: '退出登录 / 切换账号', desc: '使用其他邮箱登录', action: 'logout' },
        { key: 'about', icon: 'ℹ️', text: '关于职途AI', desc: '产品定位与功能说明', action: 'about' }
      ]
    });

    const resumeCount = isStudent ? store.listResumes(user.id).length : store.listResumes().length;
    const interviewCount = isStudent ? store.listInterviews(user.id).length : store.listInterviews().length;

    this.setData({
      user,
      roleLabel: util.roleLabel(user.role),
      avatar: user.avatar || (user.name || '?').slice(0, 1),
      profileLine,
      targetText,
      stats: {
        skills: (user.skills || []).length,
        projects: (user.projects || []).length,
        resumes: resumeCount,
        interviews: interviewCount
      },
      menuGroups
    });
  },

  onMenuTap(e) {
    const { action, url, tab } = e.currentTarget.dataset;
    if (action === 'edit') { this.openEdit(); return; }
    if (action === 'logout') { this.logout(); return; }
    if (action === 'about') { this.showAbout(); return; }
    if (!url) return;
    if (tab) wx.switchTab({ url });
    else wx.navigateTo({ url });
  },

  openEdit() {
    const u = this.data.user;
    const gradeIndex = Math.max(0, util.GRADE_OPTIONS.indexOf(u.grade));
    this.setData({
      showEdit: true,
      gradeIndex,
      editForm: {
        name: u.name || '',
        phone: u.phone || '',
        email: u.email || '',
        school: u.school || '',
        major: u.major || '',
        company: u.company || '',
        title: u.title || '',
        targetJobTitle: u.targetJobTitle || '',
        awards: u.awards || '',
        bio: u.bio || ''
      }
    });
  },

  closeEdit() {
    this.setData({ showEdit: false });
  },

  onEditInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['editForm.' + field]: e.detail.value });
  },

  onGradeChange(e) {
    this.setData({ gradeIndex: Number(e.detail.value) });
  },

  async saveEdit() {
    const f = this.data.editForm;
    const name = (f.name || '').trim();
    if (!name) {
      wx.showToast({ title: '姓名不能为空', icon: 'none' });
      return;
    }
    const u = this.data.user;
    const patch = {
      name,
      avatar: name.slice(0, 1),
      phone: (f.phone || '').trim(),
      email: (f.email || '').trim(),
      bio: (f.bio || '').trim(),
      awards: (f.awards || '').trim()
    };
    if (u.role === 'student') {
      patch.school = (f.school || '').trim();
      patch.major = (f.major || '').trim();
      patch.grade = util.GRADE_OPTIONS[this.data.gradeIndex];
      patch.targetJobTitle = (f.targetJobTitle || '').trim();
      const matched = store.listJobs().find((j) => j.title === patch.targetJobTitle);
      patch.targetJobId = matched ? matched.id : '';
    } else if (u.role === 'teacher') {
      patch.school = (f.school || '').trim();
    } else {
      patch.company = (f.company || '').trim();
      patch.title = (f.title || '').trim();
    }
    try {
      await store.updateUser(u.id, patch);
      this.setData({ showEdit: false });
      await this.load();
      wx.showToast({ title: '资料已更新', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: e.message || '保存失败，请稍后重试', icon: 'none' });
    }
  },

  logout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后可使用其他邮箱重新登录，云端数据不会丢失。确定退出吗？',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await store.signOut();
        } catch (e) {
          // 即使网络失败也回到登录页
        }
        wx.reLaunch({ url: '/pages/login/login' });
      }
    });
  },

  showAbout() {
    wx.showModal({
      title: '关于职途AI',
      content: '职途AI 面向人工智能等专业学生，提供岗位技能解析、技能自评、AI 简历生成、文字 / 电话 / 视频模拟面试、人岗匹配推荐和教师学情看板，帮助学生从大一开始找到方向，让老师推荐人才有理有据。\n\n数据保存在云端，支持多设备同步与师生协作。',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  noop() {}
});
