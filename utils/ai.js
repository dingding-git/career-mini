// 本地 AI 能力引擎：岗位技能解析、人岗匹配、简历生成、模拟面试出题与评估、成长路径
// 全部规则内置、离线可运行；后续接入云端大模型时可直接替换本文件的同名函数

const { SKILLS, SKILL_MAP } = require('./skills');

const LEVEL_TEXT = ['', '了解', '熟悉', '掌握', '熟练', '精通'];

function escapeReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiAlias(a) {
  return /^[a-z0-9+#./ -]+$/.test(a);
}

function matchAlias(textLower, alias) {
  const a = String(alias).toLowerCase();
  if (isAsciiAlias(a)) {
    const re = new RegExp('(^|[^a-z0-9])' + escapeReg(a) + '([^a-z0-9]|$)');
    return re.test(textLower);
  }
  return textLower.indexOf(a) >= 0;
}

function aliasIndex(textLower, alias) {
  const a = String(alias).toLowerCase();
  if (isAsciiAlias(a)) {
    const re = new RegExp('(^|[^a-z0-9])' + escapeReg(a) + '([^a-z0-9]|$)');
    const m = re.exec(textLower);
    return m ? m.index + m[1].length : -1;
  }
  return textLower.indexOf(a);
}

function findAllPositions(textLower, alias) {
  const a = String(alias).toLowerCase();
  const positions = [];
  if (isAsciiAlias(a)) {
    const re = new RegExp('(^|[^a-z0-9])' + escapeReg(a) + '([^a-z0-9]|$)', 'g');
    let m;
    while ((m = re.exec(textLower))) {
      positions.push(m.index + m[1].length);
      if (re.lastIndex === m.index) re.lastIndex += 1;
    }
  } else {
    let from = 0;
    let i = textLower.indexOf(a, from);
    while (i >= 0) {
      positions.push(i);
      from = i + a.length;
      i = textLower.indexOf(a, from);
    }
  }
  return positions;
}

function weightAt(lower, idx, aliasLen) {
  const start = Math.max(0, idx - 18);
  const end = Math.min(lower.length, idx + aliasLen + 18);
  const win = lower.slice(start, end);
  if (/精通|深入|核心|主导|扎实|熟练掌握|深刻理解|熟练运用/.test(win)) return 3;
  if (/熟悉|掌握|具备|优先|能够|会使用|熟练使用|了解|参与|负责/.test(win)) return 2;
  return 1;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function requireLevel(weight) {
  if (weight >= 3) return 4;
  if (weight === 2) return 3;
  return 2;
}

function levelLabel(level) {
  return LEVEL_TEXT[clamp(level, 0, 5)] || '了解';
}

// ============ 岗位 JD 解析 ============

function detectDirection(skills) {
  if (!skills.length) return '综合方向';
  const catCount = {};
  skills.forEach((s) => {
    const info = SKILL_MAP[s.name];
    const cat = info ? info.cat : '产品与通用';
    catCount[cat] = (catCount[cat] || 0) + s.weight;
  });
  let topCat = '产品与通用';
  let max = 0;
  Object.keys(catCount).forEach((k) => {
    if (catCount[k] > max) {
      max = catCount[k];
      topCat = k;
    }
  });
  if (topCat === 'AI与数据') return 'AI / 数据方向';
  if (topCat === '工程实践') return '工程研发方向';
  if (topCat === '编程基础') return '技术研发方向';
  return '产品 / 综合方向';
}

function analyzeJob(jd, title) {
  const text = String(jd || '').trim();
  const lower = text.toLowerCase();
  const found = [];
  SKILLS.forEach((skill) => {
    const positions = [];
    skill.aliases.forEach((a) => {
      findAllPositions(lower, a).forEach((p) => {
        positions.push({ p, len: String(a).length });
      });
    });
    if (!positions.length) return;
    let weight = 1;
    positions.forEach((item) => {
      weight = Math.max(weight, weightAt(lower, item.p, item.len));
    });
    if (skill.cat === '产品与通用' && weight === 3) weight = 2;
    if (positions.length >= 2 && weight === 1 && skill.cat !== '产品与通用') weight = 2;
    found.push({ name: skill.name, cat: skill.cat, weight, order: found.length });
  });
  found.sort((a, b) => (b.weight - a.weight) || (a.order - b.order));
  const skills = found.slice(0, 10).map((s) => ({ name: s.name, cat: s.cat, weight: s.weight }));

  // 岗位职责拆句
  const rawParts = text.split(/[\n。；;]/).map((s) => s.replace(/^[\s\d、.．)）\-•·]+/, '').trim()).filter((s) => s.length >= 6);
  let responsibilities = rawParts.filter((s) => /负责|参与|协助|完成|跟进|维护|设计|开发|搭建|推进|支持/.test(s));
  if (!responsibilities.length) responsibilities = rawParts.slice(0, 3);
  responsibilities = responsibilities.slice(0, 5).map((s) => (s.length > 56 ? s.slice(0, 56) + '…' : s));

  const direction = detectDirection(skills);
  const highCount = skills.filter((s) => s.weight >= 3).length;
  const level = highCount >= 3 ? '较高' : (highCount >= 1 || skills.length >= 5 ? '中等' : '基础');
  const topNames = skills.slice(0, 3).map((s) => s.name);
  const summary = skills.length
    ? `${title || '该岗位'}属于${direction}，共识别出 ${skills.length} 项技能要求，核心集中在${topNames.join('、')}；整体门槛${level}。建议优先补齐高权重技能，并准备 1-2 个与岗位直接相关的项目经历。`
    : '暂未从岗位描述中识别出明确技能关键词，建议把岗位职责写得更具体一些（例如使用的编程语言、框架、业务场景）。';

  const topics = [];
  skills.slice(0, 4).forEach((s) => {
    const info = SKILL_MAP[s.name];
    if (info && info.q) {
      topics.push({ skill: s.name, question: info.q.text });
    }
  });

  return { skills, responsibilities, summary, direction, level, topics };
}

// ============ 人岗匹配 ============

function getSkillLevel(user, name) {
  const list = (user && user.skills) || [];
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].name === name) return list[i].level || 0;
  }
  return 0;
}

function matchScore(user, job) {
  const jobSkills = (job && job.skills) || [];
  const result = { score: 0, matched: [], weak: [], missing: [], reasons: [], total: jobSkills.length };
  if (!user || !jobSkills.length) return result;
  let totalWeight = 0;
  let gotWeight = 0;
  jobSkills.forEach((js) => {
    const level = getSkillLevel(user, js.name);
    const need = requireLevel(js.weight);
    const w = js.weight || 1;
    totalWeight += w;
    gotWeight += w * Math.min(1, level / need);
    const item = { name: js.name, weight: w, level, need, levelText: level ? levelLabel(level) : '未掌握' };
    if (level >= need) result.matched.push(item);
    else if (level > 0) result.weak.push(item);
    else result.missing.push(item);
  });
  let base = totalWeight ? (gotWeight / totalWeight) * 100 : 0;

  // 项目经历加成
  const projectSkills = {};
  ((user && user.projects) || []).forEach((p) => {
    (p.skills || []).forEach((s) => { projectSkills[s] = true; });
  });
  const overlap = jobSkills.filter((js) => projectSkills[js.name]).length;
  const bonus = Math.min(8, overlap * 2);

  // 意向匹配加成
  let intentionBonus = 0;
  if (user.targetJobId && user.targetJobId === job.id) intentionBonus = 4;
  else if (user.targetJobTitle && job.title && (user.targetJobTitle.indexOf(job.title) >= 0 || job.title.indexOf(user.targetJobTitle) >= 0)) intentionBonus = 3;

  result.score = Math.round(clamp(base + bonus + intentionBonus, 0, 98));
  result.matchedCount = result.matched.length;
  result.reasons = [];
  result.reasons.push(`已具备 ${result.matched.length}/${jobSkills.length} 项岗位要求技能`);
  if (overlap) result.reasons.push(`项目经历覆盖 ${overlap} 项岗位技能`);
  if (intentionBonus) result.reasons.push('求职意向与岗位高度一致');
  if (result.missing.length) result.reasons.push(`还缺 ${result.missing.length} 项关键技能，可按成长路径补齐`);
  return result;
}

// ============ AI 简历生成 ============

function splitSentences(text) {
  return String(text || '')
    .split(/[。；;\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 5);
}

function isLinkOnly(s) {
  const t = String(s || '').trim();
  if (!t) return true;
  // 纯括号内的非中文内容，如（dingding-git/white-tea），视为链接/仓库地址而非项目要点
  if (/^[（(][^）)]*[)）]$/.test(t) && !/[\u4e00-\u9fa5]/.test(t)) return true;
  if (/^(https?:\/\/|www\.)/i.test(t)) return true;
  if (/^[\w.-]+\/[\w./-]+$/.test(t)) return true;
  return false;
}

function cleanPointText(s) {
  return String(s || '')
    .replace(/^(项目简介|项目描述|项目内容|项目背景|项目成果)[：:]\s*/, '')
    .trim();
}

// 超长但无标点可断时，去掉结尾半个短语并补句号，避免出现生硬的省略号
function trimPoint(s, max) {
  const t = String(s || '').trim();
  if (t.length <= max) return t;
  const slice = t.slice(0, max);
  const marks = ['，', '、', ',', '；', ';', '：', ':', '。'];
  let cut = -1;
  marks.forEach((m) => {
    const i = slice.lastIndexOf(m);
    if (i > cut) cut = i;
  });
  if (cut >= max - 28) {
    const part = slice.slice(0, cut).replace(/[，,、；;：:]$/, '');
    return part + '。';
  }
  return slice + '。';
}

function generateResumeContent(user, job) {
  const jobSkills = (job && job.skills) || [];
  const weightMap = {};
  jobSkills.forEach((s) => { weightMap[s.name] = s.weight || 1; });

  const skills = (user.skills || []).map((s) => ({
    name: s.name,
    level: s.level || 1,
    cat: s.cat || (SKILL_MAP[s.name] ? SKILL_MAP[s.name].cat : ''),
    relevance: weightMap[s.name] || 0
  }));
  skills.sort((a, b) => (b.relevance - a.relevance) || (b.level - a.level));
  const pickedSkills = skills.slice(0, 8).map((s) => ({
    name: s.name,
    level: s.level,
    levelText: levelLabel(s.level),
    relevant: s.relevance > 0
  }));

  const projects = (user.projects || []).map((p) => {
    let score = 0;
    (p.skills || []).forEach((sn) => { score += weightMap[sn] ? 2 : 1; });
    const lowerDesc = String(p.desc || '').toLowerCase();
    jobSkills.forEach((js) => {
      if (lowerDesc.indexOf(js.name.toLowerCase()) >= 0) score += 1;
    });
    const rawPoints = splitSentences(p.desc)
      .map(cleanPointText)
      .filter((s) => s.length >= 5 && !isLinkOnly(s));
    // 不再限制为 2 条：按项目描述自然拆句，最多保留 5 条，每条尽量保留完整信息
    let points = rawPoints.slice(0, 5).map((s) => trimPoint(s, 110));
    if (!points.length) {
      points = [`围绕${(p.skills || []).slice(0, 3).join('、') || '项目核心模块'}完成方案设计、开发与总结。`];
    }
    return {
      id: p.id,
      name: p.name,
      role: p.role || '',
      period: p.period || '',
      skills: p.skills || [],
      desc: p.desc || '',
      points,
      relevant: score > 0
    };
  });
  projects.sort((a, b) => Number(b.relevant) - Number(a.relevant));
  const pickedProjects = projects.slice(0, 2);

  const intent = job ? job.title : (user.targetJobTitle || '人工智能相关岗位');
  const topSkillText = pickedSkills.slice(0, 3).map((s) => `${s.name}（${s.levelText}）`).join('、');
  let summary = `${user.grade || ''}${user.major || '人工智能'}专业学生，求职意向：${intent}。`;
  if (topSkillText) summary += `掌握 ${topSkillText} 等专业技能`;
  if (pickedProjects.length) {
    const projText = pickedProjects.length > 1
      ? `有「${pickedProjects[0].name}」等多段项目实践经历`
      : `有「${pickedProjects[0].name}」项目实践经历`;
    summary += `${topSkillText ? '，' : ''}${projText}，能够把技术方法应用到真实问题中`;
  }
  summary += '。学习能力强、执行力好，希望在目标岗位上持续成长。';

  return {
    intent,
    jobId: job ? job.id : '',
    jobTitle: job ? job.title : '',
    company: job ? job.company : '',
    summary,
    contact: { phone: user.phone || '', email: user.email || '' },
    education: `${user.school || '本校'} · ${user.major || '人工智能'} · ${user.grade || ''}`,
    skills: pickedSkills,
    projects: pickedProjects,
    awards: user.awards || '',
    generatedAt: Date.now()
  };
}

// 把简历结构转成纯文本，用于复制/批量导出
function resumeToText(user, content) {
  const lines = [];
  lines.push(`${user.name || '姓名'}`);
  if (content.contact && (content.contact.phone || content.contact.email)) {
    lines.push([content.contact.phone, content.contact.email].filter(Boolean).join('  |  '));
  }
  lines.push('');
  lines.push(`【求职意向】${content.intent || ''}`);
  lines.push('');
  lines.push('【教育背景】');
  lines.push(content.education || '');
  lines.push('');
  lines.push('【专业技能】');
  (content.skills || []).forEach((s) => {
    lines.push(`- ${s.name}：${s.levelText || levelLabel(s.level)}`);
  });
  if ((content.projects || []).length) {
    lines.push('');
    lines.push('【项目经历】');
    content.projects.forEach((p) => {
      const head = [p.name, p.role, p.period].filter(Boolean).join(' | ');
      lines.push(head);
      (p.points || []).forEach((pt) => lines.push(`- ${pt}`));
    });
  }
  if (content.awards) {
    lines.push('');
    lines.push('【荣誉奖项】');
    lines.push(content.awards);
  }
  lines.push('');
  lines.push('【个人总结】');
  lines.push(content.summary || '');
  return lines.join('\n');
}

// ============ 模拟面试：出题 ============

function pickSkillQuestion(skill) {
  const info = SKILL_MAP[skill];
  if (info && info.q) {
    return { text: info.q.text, keywords: info.q.keywords.slice(), tip: info.q.tip };
  }
  return {
    text: `请结合项目或学习经历，谈谈你如何在实际场景中运用「${skill}」？`,
    keywords: [skill, '项目', '场景', '方法', '结果'],
    tip: '用具体例子说明你做了什么、怎么做的、结果如何。'
  };
}

function generateQuestions(user, job, round) {
  const isSecond = Number(round) === 2;
  const jobTitle = (job && job.title) || user.targetJobTitle || '目标岗位';
  const company = (job && job.company) || '';
  const jobSkills = ((job && job.skills) || []).slice().sort((a, b) => (b.weight || 1) - (a.weight || 1));
  const match = job ? matchScore(user, job) : null;
  const projects = user.projects || [];
  const questions = [];
  let idx = 0;
  const push = (type, text, keywords, tip, skill) => {
    idx += 1;
    questions.push({ id: 'q' + idx, type, text, keywords: keywords || [], tip: tip || '', skill: skill || '' });
  };

  if (!isSecond) {
    push('开场', '你好，欢迎参加今天的面试。请先做一个 1 分钟左右的自我介绍，重点说说你的专业背景、掌握的核心技能和求职意向。',
      ['学校', '专业', '技能', '项目', '求职意向'],
      '按“我是谁 → 我会什么 → 我做过什么 → 我想做什么”四步组织，控制在 1 分钟内。');
    jobSkills.slice(0, 3).forEach((js) => {
      const q = pickSkillQuestion(js.name);
      push('专业面', q.text, q.keywords, q.tip, js.name);
    });
    if (projects.length) {
      const p = projects[0];
      const pSkills = (p.skills || []).slice(0, 3);
      push('项目面',
        `简历中提到你做过「${p.name}」${p.role ? '（' + p.role + '）' : ''}。请讲讲这个项目的背景、你负责的部分，以及遇到的最大难点和解决过程。`,
        pSkills.concat(['难点', '解决', '结果']),
        '用 STAR 法则：背景与目标 → 你的任务 → 具体行动 → 可量化的结果。', pSkills[0] || '');
    } else {
      push('项目面', '请介绍一个你投入最多精力的课程设计或个人项目，说明你承担的工作和最终成果。',
        ['背景', '任务', '行动', '结果', '收获'], '没有正式项目也可以讲课程大作业、竞赛或自学作品。');
    }
    const topSkill = jobSkills.length ? jobSkills[0].name : '岗位核心技能';
    push('场景面',
      `假设你入职${company || '我们团队'}担任${jobTitle}，面对一个陌生的${topSkill}相关任务，你会如何快速上手并保证按时交付？`,
      ['拆解', '学习', '沟通', '验证', '交付', '复盘'],
      '展示你的学习方法和推进节奏：先拆解目标、补齐知识、对齐预期、小步验证、及时同步。', topSkill);
    push('反问', '面试接近尾声，你还有什么问题想问面试官？',
      ['请问', '团队', '成长', '业务', '培养'], '准备 1-2 个关于团队业务、培养机制或岗位成长的问题，展现你的求职诚意。');
  } else {
    push('综合面', '请用三句话再次介绍自己，并说明你为什么适合这个岗位。',
      ['优势', '匹配', '岗位', '经历'], '聚焦“岗位需要什么 + 我有什么证据”，不要重复背简历。');
    push('综合面', `谈谈你未来 3-5 年的职业规划，你希望在${jobTitle}这个方向上成长为什么样的人？`,
      ['短期', '长期', '目标', '学习', '积累'], '规划要具体且与岗位相关：1 年站稳脚跟、3 年独当一面、5 年形成专长。');
    push('综合面', `你为什么选择${company || '我们公司'}和${jobTitle}这个岗位？你对我们了解多少？`,
      ['公司', '业务', '岗位', '兴趣', '匹配'], '提前了解公司业务与岗位职责，把个人兴趣、能力和公司需求连接起来。');
    push('综合面', '请分享一次你和队友意见不一致的经历，你是如何沟通并推动事情往前走的？',
      ['倾听', '沟通', '目标', '方案', '结果'], '用 STAR 法则讲清冲突点、你的沟通动作和最终结果，突出合作意识。');
    push('综合面', '讲一次你失败或受挫的经历，你从中学到了什么？后来有没有改进？',
      ['失败', '原因', '反思', '改进', '结果'], '坦诚讲失败，重点放在复盘和后续改进，不要甩锅。');
    if (match && match.missing.length) {
      const miss = match.missing[0].name;
      push('压力面', `我们注意到你在「${miss}」方面的经历相对较少，你如何看待这个短板？接下来打算怎么补？`,
        [miss, '学习', '计划', '实践', '补齐'], '承认差距但不自我否定，给出具体可执行的学习与实践计划。', miss);
    } else {
      push('压力面', '如果入职后发现工作内容和你的预期有差距，你会怎么处理？',
        ['沟通', '调整', '目标', '适应', '复盘'], '体现理性沟通和积极调整，不要直接抱怨或回避。');
    }
    push('反问', '感谢你的回答，最后你还有什么问题想问我吗？',
      ['请问', '团队', '成长', '业务'], '可以问团队当前最看重的能力、新人培养方式或业务挑战。');
  }
  return questions;
}

// ============ 模拟面试：回答评估 ============

function evaluateAnswer(q, answer, durationSec) {
  const ans = String(answer || '').trim();
  const len = ans.length;
  const lowerAns = ans.toLowerCase();

  if (q.type === '反问') {
    const good = len >= 6 && /请问|团队|成长|业务|培养|挑战|建议|了解/.test(ans);
    const score = good ? 84 : (len >= 3 ? 66 : 42);
    return {
      score,
      hit: good ? ['团队', '成长'] : [],
      missing: good ? [] : ['问题意识'],
      strengths: good ? ['主动提问，展现出对岗位的求职诚意'] : ['完成了面试流程'],
      weaknesses: good ? [] : ['反问环节可以准备 1-2 个关于团队业务或成长机制的问题'],
      suggestion: '推荐问：团队目前最看重的核心能力是什么？新人入职后有哪些培养安排？',
      wordCount: len,
      duration: durationSec || 0
    };
  }

  const keywords = q.keywords || [];
  const hit = [];
  const missing = [];
  keywords.forEach((k) => {
    const kl = String(k).toLowerCase();
    if (lowerAns.indexOf(kl) >= 0) hit.push(k);
    else missing.push(k);
  });
  const coverage = keywords.length ? hit.length / keywords.length : (len >= 30 ? 0.6 : 0.3);

  let lengthScore = 0.15;
  if (len >= 120) lengthScore = 1;
  else if (len >= 60) lengthScore = 0.86;
  else if (len >= 30) lengthScore = 0.66;
  else if (len >= 10) lengthScore = 0.42;

  const structureWords = ['首先', '其次', '然后', '最后', '第一', '第二', '背景', '任务', '行动', '结果', '因为', '所以', '例如', '数据', '提升了', '降低了', '负责', '通过'];
  let structHits = 0;
  structureWords.forEach((w) => { if (ans.indexOf(w) >= 0) structHits += 1; });
  let structureScore = 0.56;
  if (structHits >= 3) structureScore = 1;
  else if (structHits >= 1) structureScore = 0.78;

  let raw = (coverage * 0.45 + lengthScore * 0.3 + structureScore * 0.25) * 100;
  if (len < 8) raw = Math.min(raw, 42);
  if (len === 0) raw = 25;
  const score = Math.round(clamp(raw, 20, 97));

  const strengths = [];
  const weaknesses = [];
  if (coverage >= 0.45 && hit.length) strengths.push(`答到了关键要点：${hit.slice(0, 4).join('、')}`);
  if (structureScore >= 0.9) strengths.push('表达有结构，能分层次展开');
  if (len >= 100) strengths.push('回答内容充实，信息量较足');
  if (!strengths.length) strengths.push(len < 8 ? '能正面回应问题' : '回答方向基本正确，态度积极');

  if (missing.length && len >= 8) weaknesses.push(`还可以补充：${missing.slice(0, 4).join('、')}`);
  if (len < 50) weaknesses.push('回答偏简短，建议用 STAR 法则补充具体背景、行动和结果');
  if (structureScore < 0.78 && len >= 30) weaknesses.push('逻辑层次不够明显，建议用“首先 / 其次 / 最后”或“背景-行动-结果”组织表达');
  if (!weaknesses.length) weaknesses.push('可再补充一个量化数据或具体案例，让回答更有说服力');

  let suggestion = q.tip || '结合具体项目经历，用“背景-任务-行动-结果”结构作答。';
  if (len < 30) suggestion = '先用一句话给结论，再补充 1 个具体例子，把回答扩展到 80 字以上。';
  else if (missing.length >= 3) suggestion = `建议围绕「${missing.slice(0, 2).join('、')}」补充知识和案例，回答会更完整。`;

  return {
    score,
    hit,
    missing,
    strengths: strengths.slice(0, 2),
    weaknesses: weaknesses.slice(0, 2),
    suggestion,
    wordCount: len,
    duration: durationSec || 0
  };
}

function shortText(text, n) {
  const s = String(text || '');
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function buildInterviewSummary(questions, answers) {
  const list = [];
  (answers || []).forEach((a) => {
    const q = (questions || []).find((item) => item.id === a.qid);
    if (q) list.push({ q, a });
  });
  if (!list.length) {
    return { score: 0, level: '未完成', strengths: [], weaknesses: ['尚未完成任何题目'], suggestions: ['选择岗位后开始一次模拟面试'], weakSkills: [], answeredCount: 0 };
  }
  const avg = Math.round(list.reduce((sum, item) => sum + (item.a.score || 0), 0) / list.length);
  let level = '仍需提升';
  if (avg >= 85) level = '表现优秀';
  else if (avg >= 75) level = '表现良好';
  else if (avg >= 60) level = '基本合格';

  const strengths = [];
  const weaknesses = [];
  const suggestions = [];
  const weakSkillCount = {};

  list.slice().sort((x, y) => (y.a.score || 0) - (x.a.score || 0)).forEach((item) => {
    const ev = item.a.evaluation || {};
    (ev.strengths || []).forEach((s) => {
      if (strengths.indexOf(s) < 0 && strengths.length < 3) strengths.push(s);
    });
  });
  list.slice().sort((x, y) => (x.a.score || 0) - (y.a.score || 0)).forEach((item) => {
    const ev = item.a.evaluation || {};
    (ev.weaknesses || []).forEach((w) => {
      if (weaknesses.indexOf(w) < 0 && weaknesses.length < 3) weaknesses.push(w);
    });
    if ((item.a.score || 0) < 72 && item.q.skill && item.q.type !== '反问' && item.q.type !== '开场') {
      const skill = item.q.skill;
      weakSkillCount[skill] = (weakSkillCount[skill] || 0) + 1;
    }
  });
  if (!strengths.length) strengths.push('能够完整参与面试流程，态度积极');
  if (!weaknesses.length) weaknesses.push('整体表现稳定，暂未发现明显短板');

  list.slice().sort((x, y) => (x.a.score || 0) - (y.a.score || 0)).forEach((item) => {
    const ev = item.a.evaluation || {};
    if (ev.suggestion && suggestions.indexOf(ev.suggestion) < 0 && suggestions.length < 3) suggestions.push(ev.suggestion);
  });
  if (!suggestions.length) suggestions.push('保持当前状态，面试前再复盘一遍项目细节与岗位技能要求。');

  const weakSkills = Object.keys(weakSkillCount);
  if (weakSkills.length) {
    suggestions.push(`重点补齐「${weakSkills.slice(0, 3).join('、')}」相关知识点，并准备对应的项目案例，下一次面试前再练一遍。`);
  }
  return {
    score: avg,
    level,
    strengths: strengths.slice(0, 3),
    weaknesses: weaknesses.slice(0, 3),
    suggestions: suggestions.slice(0, 4),
    weakSkills,
    answeredCount: list.length
  };
}

// ============ 成长路径 ============

function buildGapPlan(user, job) {
  const match = matchScore(user, job);
  const gaps = match.missing.concat(match.weak).slice().sort((a, b) => (b.weight - a.weight) || (b.need - a.need));
  const items = gaps.map((g) => {
    const info = SKILL_MAP[g.name];
    return {
      name: g.name,
      level: g.level,
      levelText: g.level ? levelLabel(g.level) : '未掌握',
      needText: levelLabel(g.need),
      weight: g.weight,
      status: g.level > 0 ? '待提升' : '缺失',
      priority: g.weight >= 3 ? '高' : (g.weight === 2 ? '中' : '低'),
      action: info && info.learn ? info.learn : `系统学习「${g.name}」核心知识，并完成一个小练习`,
      question: info && info.q ? info.q.text : ''
    };
  });

  const weeks = [];
  const focuses = items.slice(0, 4).map((i) => i.name);
  const titles = ['打基础', '做项目', '补短板', '冲刺复盘'];
  const descs = [
    focuses[0] ? `集中学习「${focuses[0]}」核心知识，完成配套练习并整理笔记。` : '复盘目标岗位要求，明确自己的优势与差距。',
    focuses[1] ? `围绕「${focuses[1] || focuses[0]}」做一个小项目，把成果写进简历和项目经历。` : '把已有项目整理成 STAR 案例，补充量化结果。',
    focuses[2] ? `补齐「${focuses[2]}」相关知识，并结合岗位 JD 做针对性准备。` : '针对目标岗位做一次模拟面试，记录短板。',
    focuses[3] ? `完善「${focuses[3]}」的项目证据，完成一次全真模拟面试并复盘。` : '完善简历并完成二次模拟面试，对比分数变化。'
  ];
  for (let i = 0; i < 4; i += 1) {
    weeks.push({ week: `第 ${i + 1} 周`, title: titles[i], desc: descs[i], skill: focuses[i] || '' });
  }

  let projectTip = '';
  if (items.length >= 2) {
    projectTip = `建议做一个「${items[0].name} + ${items[1].name}」相关的小项目（2-3 周可完成），在简历中用“背景-做法-结果”写清楚，面试时能直接作为案例讲。`;
  } else if (items.length === 1) {
    projectTip = `建议围绕「${items[0].name}」做一个可演示的小作品，弥补该岗位唯一的技能缺口。`;
  } else {
    projectTip = '核心技能已基本覆盖，建议把现有项目打磨成 1-2 个能讲清楚的 STAR 案例，并多做模拟面试提升表达。';
  }

  return {
    match,
    items,
    weeks,
    projectTip,
    topMatched: match.matched.slice(0, 5)
  };
}

module.exports = {
  LEVEL_TEXT,
  levelLabel,
  analyzeJob,
  matchScore,
  getSkillLevel,
  generateResumeContent,
  resumeToText,
  generateQuestions,
  evaluateAnswer,
  buildInterviewSummary,
  buildGapPlan,
  shortText
};
