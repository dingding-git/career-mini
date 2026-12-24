const store = require('../../utils/store');
const util = require('../../utils/util');
const { cloud } = require('../../utils/cloud');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COUNTDOWN_SECONDS = 60;

const ROLE_OPTIONS = [
  { value: 'student', label: '学生', desc: '技能自评、AI 简历、模拟面试、成长路径' },
  { value: 'teacher', label: '教师', desc: '发布岗位、查看学情、推荐学生' },
  { value: 'enterprise', label: '企业 / 校友', desc: '录入人才需求、查看推荐学生' }
];

Page({
  data: {
    checking: true,
    step: 'verify',
    email: '',
    code: '',
    sending: false,
    submitting: false,
    countdown: 0,
    tip: '',
    error: '',
    roleOptions: ROLE_OPTIONS,
    gradeOptions: util.GRADE_OPTIONS,
    gradeIndex: 1,
    form: {
      name: '',
      roleIndex: 0,
      school: '',
      major: '人工智能',
      company: '',
      title: '',
      targetJobTitle: ''
    },
    registering: false
  },

  async onShow() {
    await this.checkSession();
  },

  onUnload() {
    this.stopCountdown();
  },

  async checkSession() {
    this.setData({ checking: true, error: '' });
    let session = null;
    try {
      const res = await cloud.auth.getSession();
      if (!res.error && res.data) session = res.data;
    } catch (e) {
      session = null;
    }
    if (!session) {
      this.setData({ checking: false, step: 'verify' });
      return;
    }
    try {
      const user = await store.refresh();
      if (user) {
        wx.switchTab({ url: '/pages/index/index' });
        return;
      }
      this.setData({
        checking: false,
        step: 'setup',
        email: (session.user && session.user.email) || this.data.email,
        'form.name': (session.user && session.user.name) || ''
      });
    } catch (e) {
      this.setData({ checking: false, step: 'verify', error: e.message || '加载失败，请稍后重试' });
    }
  },

  onEmailInput(e) {
    this.setData({ email: e.detail.value, error: '', tip: '' });
  },

  onCodeInput(e) {
    this.setData({ code: e.detail.value, error: '' });
  },

  async sendCode() {
    if (this.data.sending || this.data.countdown > 0) return;
    const email = (this.data.email || '').trim();
    if (!EMAIL_RE.test(email)) {
      this.setData({ error: '请输入正确的邮箱地址' });
      return;
    }
    this.setData({ sending: true, error: '', tip: '' });
    let sent;
    try {
      sent = await cloud.auth.sendOtp({ email });
    } catch (e) {
      sent = { data: null, error: { message: '验证码发送失败，请检查网络后重试' } };
    }
    this.setData({ sending: false });
    if (sent.error) {
      this.setData({ error: sent.error.message || '验证码发送失败，请稍后重试' });
      return;
    }
    this.challenge = {
      email,
      verificationId: sent.data.verificationId,
      isExistingUser: sent.data.isExistingUser
    };
    this.setData({ tip: '验证码已发送到邮箱，请查收（没收到可看看垃圾邮件箱）', countdown: COUNTDOWN_SECONDS });
    this.startCountdown();
  },

  startCountdown() {
    this.stopCountdown();
    this.timer = setInterval(() => {
      const next = this.data.countdown - 1;
      if (next <= 0) {
        this.stopCountdown();
        this.setData({ countdown: 0 });
        return;
      }
      this.setData({ countdown: next });
    }, 1000);
  },

  stopCountdown() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  },

  async submitCode() {
    if (this.data.submitting) return;
    const email = (this.data.email || '').trim();
    const code = (this.data.code || '').trim();
    if (!EMAIL_RE.test(email)) {
      this.setData({ error: '请输入正确的邮箱地址' });
      return;
    }
    if (!code) {
      this.setData({ error: '请输入邮箱收到的验证码' });
      return;
    }
    const pending = this.challenge;
    if (!pending || pending.email !== email) {
      this.setData({ error: '请先获取当前邮箱的验证码' });
      return;
    }
    this.setData({ submitting: true, error: '', tip: '' });
    let completed;
    try {
      completed = await cloud.auth.verifyOtp({
        email: pending.email,
        verificationId: pending.verificationId,
        isExistingUser: pending.isExistingUser,
        token: code
      });
    } catch (e) {
      completed = { data: null, error: { message: '登录失败，请重试' } };
    }
    if (completed.error) {
      this.setData({ submitting: false, error: completed.error.message || '验证码不正确或已过期，请重试' });
      return;
    }
    this.challenge = null;
    this.stopCountdown();
    try {
      const user = await store.refresh();
      if (user) {
        wx.showToast({ title: '登录成功', icon: 'success' });
        setTimeout(() => { wx.switchTab({ url: '/pages/index/index' }); }, 300);
        return;
      }
      this.setData({
        submitting: false,
        step: 'setup',
        email: pending.email,
        'form.name': (completed.data && completed.data.user && completed.data.user.name) || '',
        tip: ''
      });
    } catch (e) {
      this.setData({ submitting: false, error: e.message || '加载数据失败，请稍后重试' });
    }
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['form.' + field]: e.detail.value, error: '' });
  },

  onRolePick(e) {
    this.setData({ 'form.roleIndex': Number(e.currentTarget.dataset.index), error: '' });
  },

  onGradeChange(e) {
    this.setData({ gradeIndex: Number(e.detail.value) });
  },

  async onRegister() {
    if (this.data.registering) return;
    const f = this.data.form;
    const name = (f.name || '').trim();
    if (!name) {
      this.setData({ error: '请先填写姓名或昵称' });
      return;
    }
    const role = ROLE_OPTIONS[f.roleIndex].value;
    const profile = {
      role,
      name,
      avatar: name.slice(0, 1),
      school: role === 'student' ? (f.school || '本校') : (role === 'teacher' ? (f.school || '人工智能学院') : ''),
      major: role === 'student' ? (f.major || '人工智能') : '',
      grade: role === 'student' ? util.GRADE_OPTIONS[this.data.gradeIndex] : '',
      company: role === 'enterprise' ? (f.company || '') : '',
      title: role === 'enterprise' ? (f.title || '招聘负责人') : '',
      email: this.data.email,
      phone: '',
      bio: role === 'student' ? '正在使用职途AI规划职业发展方向。' : '关注学生职业发展与人才匹配。',
      targetJobId: '',
      targetJobTitle: role === 'student' ? (f.targetJobTitle || '') : '',
      skills: [],
      wants: [],
      projects: [],
      awards: ''
    };
    this.setData({ registering: true, error: '' });
    try {
      await store.createUser(profile);
      this.setData({ registering: false });
      wx.showToast({ title: '资料已保存', icon: 'success' });
      setTimeout(() => { wx.switchTab({ url: '/pages/index/index' }); }, 350);
    } catch (e) {
      this.setData({ registering: false, error: e.message || '保存失败，请稍后重试' });
    }
  },

  async switchEmail() {
    try { await store.signOut(); } catch (e) {}
    this.challenge = null;
    this.stopCountdown();
    this.setData({ step: 'verify', code: '', tip: '', error: '', countdown: 0 });
  }
});
