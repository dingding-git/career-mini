const store = require('../../utils/store');
const ai = require('../../utils/ai');
const util = require('../../utils/util');
const { SKILLS, SKILL_MAP, CATEGORIES } = require('../../utils/skills');

const STAR_NUMS = [1, 2, 3, 4, 5];

Page({
  data: {
    user: null,
    groups: [],
    abilityIndex: 0,
    skillCount: 0,
    projectCount: 0,
    wantList: [],
    projectRows: [],
    // 技能选择弹层
    picker: { show: false, mode: 'skill', keyword: '', title: '', items: [] },
    // 项目表单
    projectForm: { show: false, editId: '', name: '', role: '', period: '', desc: '', error: '', skillOptions: [] }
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
    this.reload(user);
  },

  reload(user) {
    const skills = user.skills || [];
    const cats = CATEGORIES.concat(['其他']);
    const groups = cats.map((cat) => {
      const items = skills.filter((s) => {
        const sc = s.cat || (SKILL_MAP[s.name] ? SKILL_MAP[s.name].cat : '其他');
        return (CATEGORIES.indexOf(sc) >= 0 ? sc : '其他') === cat;
      }).map((s) => ({
        name: s.name,
        level: s.level || 1,
        levelText: ai.levelLabel(s.level || 1),
        cat,
        stars: STAR_NUMS.map((n) => ({ n, on: n <= (s.level || 1) }))
      }));
      return { cat, items, count: items.length };
    }).filter((g) => g.count > 0);

    const avg = skills.length ? skills.reduce((sum, s) => sum + (s.level || 1), 0) / skills.length : 0;
    const abilityIndex = Math.round((avg / 5) * 100);

    const projectRows = (user.projects || []).map((p) => ({
      id: p.id,
      name: p.name,
      role: p.role || '',
      period: p.period || '',
      desc: p.desc || '',
      skills: p.skills || []
    }));

    const wants = user.wants || [];
    const wantList = wants.map((w) => ({ name: w, inCatalog: !!SKILL_MAP[w] }));

    this.setData({
      user,
      groups,
      abilityIndex,
      skillCount: skills.length,
      projectCount: projectRows.length,
      wantList,
      projectRows
    });
  },

  async persist(patch) {
    const user = store.getCurrentUser();
    if (!user) return null;
    try {
      const updated = await store.updateUser(user.id, patch);
      this.reload(updated);
      return updated;
    } catch (e) {
      wx.showToast({ title: e.message || '保存失败，请稍后重试', icon: 'none' });
      return null;
    }
  },

  // ===== 技能评分 =====
  async setLevel(e) {
    const name = e.currentTarget.dataset.name;
    const level = Number(e.currentTarget.dataset.level);
    const user = store.getCurrentUser();
    const skills = ((user && user.skills) || []).map((s) => (s.name === name ? Object.assign({}, s, { level }) : s));
    const updated = await this.persist({ skills });
    if (updated) wx.showToast({ title: `${name}：${ai.levelLabel(level)}`, icon: 'none' });
  },

  removeSkill(e) {
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '移除技能',
      content: `确定从技能清单中移除「${name}」吗？`,
      success: async (res) => {
        if (res.confirm) {
          const user = store.getCurrentUser();
          if (!user) return;
          const skills = (user.skills || []).filter((s) => s.name !== name);
          await this.persist({ skills });
        }
      }
    });
  },

  // ===== 添加技能 / 想学技能 =====
  openAddSkill() {
    this.openPicker('skill');
  },

  openAddWant() {
    this.openPicker('want');
  },

  openPicker(mode) {
    const user = store.getCurrentUser();
    const owned = {};
    (user.skills || []).forEach((s) => { owned[s.name] = true; });
    const wants = user.wants || [];
    const items = SKILLS.filter((s) => {
      if (mode === 'skill') return !owned[s.name];
      return !owned[s.name] && wants.indexOf(s.name) < 0;
    }).map((s) => ({ name: s.name, cat: s.cat }));
    this.setData({
      picker: {
        show: true,
        mode,
        keyword: '',
        title: mode === 'skill' ? '添加已掌握技能' : '添加想学技能',
        items
      }
    });
  },

  closePicker() {
    this.setData({ 'picker.show': false });
  },

  onPickerInput(e) {
    const raw = (e.detail.value || '').trim();
    const kw = raw.toLowerCase();
    const user = store.getCurrentUser();
    const owned = {};
    (user.skills || []).forEach((s) => { owned[s.name] = true; });
    const ownedLower = Object.keys(owned).map((n) => n.toLowerCase());
    const wants = user.wants || [];
    const mode = this.data.picker.mode;
    let items = SKILLS.filter((s) => {
      if (mode === 'skill' && owned[s.name]) return false;
      if (mode === 'want' && (owned[s.name] || wants.indexOf(s.name) >= 0)) return false;
      if (!kw) return true;
      return s.name.toLowerCase().indexOf(kw) >= 0 || s.cat.indexOf(kw) >= 0;
    }).map((s) => ({ name: s.name, cat: s.cat }));
    // 输入到词表里没有的技能时，提供“添加自定义技能”入口
    if (raw && raw.length <= 20) {
      const inCatalog = SKILLS.some((s) => s.name.toLowerCase() === kw);
      const alreadyOwned = ownedLower.indexOf(kw) >= 0;
      const alreadyWant = wants.some((w) => String(w).toLowerCase() === kw);
      const canAddCustom = mode === 'skill' ? (!inCatalog && !alreadyOwned) : (!inCatalog && !alreadyOwned && !alreadyWant);
      if (canAddCustom) {
        items = [{ name: raw, cat: '自定义技能 · 点击添加', custom: true }].concat(items);
      }
    }
    this.setData({ 'picker.keyword': e.detail.value, 'picker.items': items });
  },

  async pickSkill(e) {
    const name = e.currentTarget.dataset.name;
    const mode = this.data.picker.mode;
    const user = store.getCurrentUser();
    if (!user) return;
    let updated = null;
    if (mode === 'skill') {
      const info = SKILL_MAP[name];
      const skills = (user.skills || []).concat([{ name, level: 2, cat: info ? info.cat : '其他' }]);
      const wants = (user.wants || []).filter((w) => w !== name);
      updated = await this.persist({ skills, wants });
    } else {
      const wants = (user.wants || []).concat([name]);
      updated = await this.persist({ wants });
    }
    if (!updated) return;
    wx.showToast({ title: mode === 'skill' ? `已添加「${name}」` : `已加入想学「${name}」`, icon: 'none' });
    this.setData({ 'picker.show': false });
  },

  async removeWant(e) {
    const name = e.currentTarget.dataset.name;
    const user = store.getCurrentUser();
    if (!user) return;
    const wants = (user.wants || []).filter((w) => w !== name);
    await this.persist({ wants });
  },

  // ===== 项目经历 =====
  skillOptionPool() {
    const user = store.getCurrentUser();
    const names = [];
    const add = (n) => { if (n && names.indexOf(n) < 0) names.push(n); };
    (user.skills || []).forEach((s) => add(s.name));
    const job = store.listJobs().find((j) => j.id === user.targetJobId);
    if (job) (job.skills || []).forEach((s) => add(s.name));
    return names.map((n) => ({ name: n, on: false }));
  },

  openAddProject() {
    this.setData({
      projectForm: {
        show: true, editId: '', name: '', role: '', period: '', desc: '', error: '',
        skillOptions: this.skillOptionPool()
      }
    });
  },

  openEditProject(e) {
    const id = e.currentTarget.dataset.id;
    const user = store.getCurrentUser();
    const p = (user.projects || []).find((x) => x.id === id);
    if (!p) return;
    const pool = this.skillOptionPool();
    const selected = p.skills || [];
    (p.skills || []).forEach((n) => {
      if (!pool.some((x) => x.name === n)) pool.push({ name: n, on: false });
    });
    pool.forEach((x) => { x.on = selected.indexOf(x.name) >= 0; });
    this.setData({
      projectForm: {
        show: true, editId: id, name: p.name, role: p.role || '', period: p.period || '', desc: p.desc || '',
        error: '', skillOptions: pool
      }
    });
  },

  closeProject() {
    this.setData({ 'projectForm.show': false });
  },

  onProjectInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['projectForm.' + field]: e.detail.value, 'projectForm.error': '' });
  },

  toggleProjectSkill(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const opts = this.data.projectForm.skillOptions.map((o, i) => (i === idx ? Object.assign({}, o, { on: !o.on }) : o));
    this.setData({ 'projectForm.skillOptions': opts });
  },

  async saveProject() {
    const f = this.data.projectForm;
    const name = (f.name || '').trim();
    if (!name) {
      this.setData({ 'projectForm.error': '请填写项目名称' });
      return;
    }
    const desc = (f.desc || '').trim();
    if (desc.length < 10) {
      this.setData({ 'projectForm.error': '请用至少 10 个字描述项目内容和成果（建议包含数据结果）' });
      return;
    }
    const user = store.getCurrentUser();
    if (!user) return;
    const skills = f.skillOptions.filter((o) => o.on).map((o) => o.name);
    let projects = (user.projects || []).slice();
    if (f.editId) {
      projects = projects.map((p) => (p.id === f.editId ? { id: p.id, name, role: f.role.trim(), period: f.period.trim(), desc, skills } : p));
    } else {
      projects.push({ id: util.uid('p'), name, role: f.role.trim(), period: f.period.trim(), desc, skills });
    }
    const updated = await this.persist({ projects });
    if (!updated) return;
    this.setData({ 'projectForm.show': false });
    wx.showToast({ title: '项目经历已保存', icon: 'success' });
  },

  deleteProject(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除项目经历',
      content: '删除后简历中将不再包含该项目，确定删除吗？',
      confirmColor: '#dc2626',
      success: async (res) => {
        if (res.confirm) {
          const user = store.getCurrentUser();
          if (!user) return;
          const projects = (user.projects || []).filter((p) => p.id !== id);
          await this.persist({ projects });
        }
      }
    });
  },

  noop() {}
});
