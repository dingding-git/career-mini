// 云端大模型能力封装：所有调用都带固定 system 提示词，失败时抛错由页面回退本地规则引擎
const { cloud } = require('./cloud');
const { SKILL_MAP } = require('./skills');

// 优先使用免费模型档，免费模型不可用时才回退到其他可用模型
const PREFERRED_MODELS = ['hy4flash-free', 'hy4free', 'deepseek-v4.1-flash', 'glm-5.3-flash', 'hy4std', 'fast-model', 'balanced-model'];
let cachedModel = null;
let modelLoading = null;

async function getModel() {
  if (cachedModel) return cachedModel;
  if (!modelLoading) {
    modelLoading = cloud.llm.models
      .list()
      .then((models) => {
        const list = (models || []).filter((m) => m && m.id && m.disabled !== true && m.enabled !== false);
        if (!list.length) return null;
        let chosen = null;
        for (let i = 0; i < PREFERRED_MODELS.length; i += 1) {
          const found = list.find((m) => m.id === PREFERRED_MODELS[i]);
          if (found) {
            chosen = found;
            break;
          }
        }
        cachedModel = chosen || list[0];
        return cachedModel;
      })
      .catch(() => null)
      .then((m) => {
        modelLoading = null;
        return m;
      });
  }
  return modelLoading;
}

function extractJSON(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(s);
  } catch (e) {
    // 截取第一个 JSON 对象或数组
    const firstObj = s.indexOf('{');
    const firstArr = s.indexOf('[');
    let start = -1;
    let open = '';
    if (firstObj >= 0 && (firstArr < 0 || firstObj < firstArr)) {
      start = firstObj;
      open = '{';
    } else if (firstArr >= 0) {
      start = firstArr;
      open = '[';
    }
    if (start < 0) throw new Error('LLM 返回内容不是有效 JSON');
    const close = open === '{' ? '}' : ']';
    const end = s.lastIndexOf(close);
    if (end <= start) throw new Error('LLM 返回内容不是有效 JSON');
    return JSON.parse(s.slice(start, end + 1));
  }
}

async function chatJSON(system, user) {
  const model = await getModel();
  if (!model) throw new Error('LLM_NO_MODEL');
  let text = '';
  const controller = new AbortController();
  const timer = setTimeout(() => {
    try { controller.abort(); } catch (e) {}
  }, 45000);
  try {
    for await (const chunk of cloud.llm.chat.completions.create({
      model: model.id,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      stream: true,
      temperature: 0.4,
      signal: controller.signal
    })) {
      const choice = chunk && chunk.choices && chunk.choices[0];
      const delta = choice && choice.delta;
      if (delta && delta.content) text += delta.content;
    }
  } finally {
    clearTimeout(timer);
  }
  return extractJSON(text);
}

function llmErrorText(error) {
  const err = error || {};
  const code = (err.error && err.error.code) || err.code || '';
  if (code === 'capability_disabled') return 'AI 能力暂未开启';
  if (code === 'login_required') return '请先登录后再使用 AI 能力';
  if (code === 'model_not_granted') return '当前模型暂不可用';
  if (code === 'quota_rate_limited' || String(code).indexOf('quota_') === 0) return 'AI 调用较频繁，请稍后再试';
  if (String(code).indexOf('gateway_') === 0 || String(code).indexOf('model_') === 0) return 'AI 服务繁忙，已切换为本地规则引擎';
  if (code === 'LLM_NO_MODEL') return '暂无可用模型';
  return 'AI 服务暂不可用，已切换为本地规则引擎';
}

function cleanStr(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  return s.length > max ? s.slice(0, max) : s;
}

function cleanStrArr(v, maxItems, maxLen) {
  if (!Array.isArray(v)) return [];
  const out = [];
  v.forEach((item) => {
    const s = cleanStr(item, maxLen);
    if (s && out.indexOf(s) < 0) out.push(s);
  });
  return out.slice(0, maxItems);
}

const DIRECTIONS = ['AI / 数据方向', '工程研发方向', '技术研发方向', '产品 / 综合方向'];
const LEVELS = ['基础', '中等', '较高'];

// ============ 1. 岗位 JD 技能解析 ============
async function analyzeJobAI(title, jd, localBase) {
  const allowedNames = Object.keys(SKILL_MAP);
  const sys = '你是资深招聘分析师和职业规划师。你只输出严格 JSON，不输出任何解释或 markdown 代码块。只能使用给定技能词表中的原始技能名称，不得编造技能名。';
  const user = [
    '请根据岗位名称和岗位描述（JD），识别该岗位要求的技能与画像。',
    '技能词表（只能从中选择，名称必须完全一致）：',
    allowedNames.join('、'),
    '',
    `岗位名称：${cleanStr(title, 60)}`,
    `岗位描述：\n${String(jd || '').slice(0, 2000)}`,
    '',
    '输出 JSON 格式：{"skills":[{"name":"技能名","weight":1}],"responsibilities":["职责1"],"summary":"岗位画像与准备建议","direction":"方向","level":"中等"}',
    '要求：1) skills 取 3-8 个最关键技能，weight 取 1/2/3：3=核心要求（精通/核心/主导/扎实），2=重要要求（熟悉/掌握/具备），1=加分项（了解/优先）；2) responsibilities 3-5 条，每条不超过 40 字，基于 JD 原文提炼，不得编造；3) summary 不超过 140 字，点明方向、核心技能与准备建议；4) direction 只能取：' + DIRECTIONS.join(' / ') + '；5) level 只能取：' + LEVELS.join(' / ') + '。'
  ].join('\n');
  const data = await chatJSON(sys, user);
  const rows = Array.isArray(data && data.skills) ? data.skills : [];
  const seen = {};
  const skills = [];
  rows.forEach((row) => {
    const name = cleanStr(row && row.name, 30);
    if (!name || !SKILL_MAP[name] || seen[name]) return;
    seen[name] = true;
    const w = Number(row.weight);
    const weight = w >= 3 ? 3 : (w === 2 ? 2 : 1);
    skills.push({ name, cat: SKILL_MAP[name].cat, weight });
  });
  if (skills.length < 2) throw new Error('LLM 技能解析结果无效');
  skills.sort((a, b) => b.weight - a.weight);
  const picked = skills.slice(0, 8);
  const responsibilities = cleanStrArr(data.responsibilities, 5, 60);
  const summary = cleanStr(data.summary, 220);
  const direction = DIRECTIONS.indexOf(data.direction) >= 0 ? data.direction : (localBase ? localBase.direction : '综合方向');
  const level = LEVELS.indexOf(data.level) >= 0 ? data.level : (localBase ? localBase.level : '中等');
  const topics = [];
  picked.slice(0, 4).forEach((s) => {
    const info = SKILL_MAP[s.name];
    if (info && info.q) topics.push({ skill: s.name, question: info.q.text });
  });
  return {
    skills: picked,
    responsibilities: responsibilities.length ? responsibilities : (localBase ? localBase.responsibilities : []),
    summary: summary.length >= 15 ? summary : (localBase ? localBase.summary : ''),
    direction,
    level,
    topics: topics.length ? topics : (localBase ? localBase.topics : []),
    aiEnhanced: true
  };
}

// ============ 2. 简历润色（只改写，不新增事实） ============
async function polishResumeAI(baseContent, user, job) {
  const sys = '你是资深简历顾问，擅长把学生的真实经历改写成简洁、专业、有说服力的简历内容。只能使用输入中已有的事实，绝对不得编造公司、数据、奖项、技能或项目结果。只输出严格 JSON，不输出任何解释。';
  const input = {
    intent: baseContent.intent || '',
    summary: baseContent.summary || '',
    skills: (baseContent.skills || []).map((s) => `${s.name}（${s.levelText || ''}）`).join('、'),
    projects: (baseContent.projects || []).map((p) => ({
      name: p.name,
      role: p.role || '',
      period: p.period || '',
      desc: cleanStr(p.desc || (p.points || []).join('；'), 320)
    }))
  };
  const userMsg = [
    '请基于以下简历草稿进行润色。要求：1) 重新撰写 summary，不超过 120 字，突出与求职意向最匹配的技能、项目和优势，不夸大；不要在 summary 中出现“匹配度”“百分比”“得分”等系统计算数据，也不要写“正在补齐短板”之类的短板提示；2) 为每个项目根据 desc 提炼 2-4 条要点（内容多时最多 5 条），每条 25-60 字，动词开头，保留原有事实、数据与技术名词，不得新增事实，不要以“项目简介：”开头，不要输出 GitHub 链接或仓库地址；3) 项目名称必须与输入完全一致，不要新增或删除项目。',
    `目标岗位：${job ? job.title + ' · ' + (job.company || '') : (baseContent.intent || '未指定')}`,
    '简历草稿 JSON：',
    JSON.stringify(input),
    '输出 JSON 格式：{"summary":"...","projects":[{"name":"项目名","points":["要点1","要点2"]}]}'
  ].join('\n');
  const data = await chatJSON(sys, userMsg);
  const summary = cleanStr(data && data.summary, 200);
  const merged = Object.assign({}, baseContent);
  // 兜底过滤系统计算口径，避免“匹配度 21%”这类内容进入简历
  if (summary.length >= 15 && !/匹配度|百分比|得分|补齐短板/.test(summary)) merged.summary = summary;
  const incoming = Array.isArray(data && data.projects) ? data.projects : [];
  if (incoming.length && Array.isArray(baseContent.projects)) {
    let changed = false;
    merged.projects = baseContent.projects.map((p) => {
      const hit = incoming.find((x) => x && x.name === p.name);
      if (!hit) return p;
      const points = cleanStrArr(hit.points, 5, 100).filter((pt) => !/github|gitee|gitlab/i.test(pt) && !/^[（(]?[\w.-]+\/[\w./-]+[)）]?$/.test(pt));
      if (points.length) {
        changed = true;
        return Object.assign({}, p, { points });
      }
      return p;
    });
    if (!changed) merged.projects = baseContent.projects;
  }
  if (user && user.name) merged.aiEnhanced = true;
  return merged;
}

// ============ 3. 模拟面试出题 ============
const TYPE_LABELS = ['开场', '专业面', '项目面', '场景面', '综合面', '压力面', '反问'];

async function generateQuestionsAI(user, job, round, localQuestions) {
  const isSecond = Number(round) === 2;
  const sys = '你是一名经验丰富的校招面试官，风格真实、专业、有针对性，善于结合候选人简历与岗位要求追问细节。只输出严格 JSON，不输出任何解释或 markdown。';
  const jobSkills = ((job && job.skills) || []).map((s) => `${s.name}(${s.weight === 3 ? '核心' : (s.weight === 2 ? '重要' : '加分')})`).join('、');
  const projects = (user.projects || []).map((p) => `${p.name}（${p.role || ''}）：${String(p.desc || '').slice(0, 80)}`).join('；');
  const planText = isSecond
    ? '本轮为二面（综合面），共 7 题：综合面 4 题（含求职动机、职业规划、团队协作、失败复盘等）、压力面 2 题（结合候选人短板或岗位压力场景）、反问 1 题。'
    : '本轮为一面（专业面），共 7 题：开场自我介绍 1 题、专业面 3 题（针对岗位核心技能，考察原理与项目应用深度）、项目面 1 题（深挖候选人简历项目）、场景面 1 题、反问 1 题。';
  const userMsg = [
    '请根据以下信息为候选人设计一套模拟面试题。',
    `岗位：${job ? job.title + ' · ' + (job.company || '') : (user.targetJobTitle || '目标岗位')}`,
    `岗位技能要求：${jobSkills || '（无明确技能，按岗位名称推断）'}`,
    `候选人：${user.grade || ''}${user.major || ''}，技能：${(user.skills || []).map((s) => s.name + (s.level >= 3 ? '较强' : '')).join('、') || '暂无'}`,
    `候选人项目：${projects || '暂无项目经历'}`,
    planText,
    '',
    '要求：题目必须针对该岗位和该候选人，专业题要有深度且不能照搬常见八股；至少 1 题追问项目中可验证的细节；每题给出 3-6 个回答应覆盖的关键词；type 只能取：' + TYPE_LABELS.join(' / ') + '；skill 填该题考察的技能名（反问/开场可留空）。',
    '输出 JSON 格式：{"questions":[{"type":"专业面","text":"面试问题","keywords":["关键词1","关键词2"],"tip":"25字以内作答提示","skill":"技能名"}]}'
  ].join('\n');
  const data = await chatJSON(sys, userMsg);
  const rows = Array.isArray(data && data.questions) ? data.questions : [];
  const out = [];
  rows.forEach((q) => {
    const type = cleanStr(q && q.type, 9);
    const text = cleanStr(q && q.text, 180);
    if (TYPE_LABELS.indexOf(type) < 0 || text.length < 8) return;
    const keywords = cleanStrArr(q && q.keywords, 6, 16);
    out.push({
      type,
      text,
      keywords: keywords.length >= 2 ? keywords : ['思路', '方法', '结果'],
      tip: cleanStr(q && q.tip, 60),
      skill: cleanStr(q && q.skill, 30)
    });
  });
  if (out.length < 5) throw new Error('LLM 出题结果无效');
  return out.slice(0, 9).map((q, i) => Object.assign({ id: 'q' + (i + 1) }, q));
}

// ============ 4. 回答评估 ============
async function evaluateAnswerAI(question, answer, durationSec) {
  const sys = '你是一名严格但建设性的面试官。请根据题目考察点评价候选人的回答，给出真实、具体、可执行的反馈，评分要有区分度，只有泛泛而谈不要给高分。你只输出严格 JSON，不输出任何解释。';
  const userMsg = [
    '请评价候选人对下面这道面试题的回答。',
    `题目类型：${question.type || ''}`,
    `题目：${cleanStr(question.text, 220)}`,
    `考察关键词：${(question.keywords || []).join('、')}`,
    `作答提示：${cleanStr(question.tip || '', 80)}`,
    `候选人回答：\n${String(answer || '').slice(0, 1200)}`,
    `作答用时：${durationSec || 0} 秒`,
    '',
    '评分标准：切题度与专业深度 50%，结构逻辑 20%，具体例子或数据 20%，表达完整度 10%；score 取 0-100 整数，低于 45 表示基本没有答到考察点。',
    '输出 JSON 格式：{"score":75,"strengths":["亮点1"],"weaknesses":["不足1"],"suggestion":"一条可执行建议","hit":["覆盖到的关键词"],"missing":["未覆盖的关键词"]}',
    '要求：strengths 与 weaknesses 各 1-2 条，每条不超过 45 字；suggestion 不超过 60 字；hit 与 missing 从考察关键词中选取；不得输出任何解释性文字之外的内容。'
  ].join('\n');
  const data = await chatJSON(sys, userMsg);
  const n = Number(data && data.score);
  if (!Number.isFinite(n)) throw new Error('LLM 评估结果无效');
  const score = Math.max(0, Math.min(100, Math.round(n)));
  const strengths = cleanStrArr(data.strengths, 2, 80);
  const weaknesses = cleanStrArr(data.weaknesses, 2, 80);
  const suggestion = cleanStr(data.suggestion, 120);
  if (!strengths.length) strengths.push('能够正面回应问题，表达意愿积极');
  if (!weaknesses.length) weaknesses.push('可补充更具体的案例或数据，增强说服力');
  if (!suggestion) suggestion = '建议用 STAR 法则补充背景、行动与结果，让回答更有说服力。';
  return {
    score,
    strengths,
    weaknesses,
    suggestion,
    hit: cleanStrArr(data.hit, 6, 20),
    missing: cleanStrArr(data.missing, 6, 20),
    wordCount: String(answer || '').length,
    duration: durationSec || 0,
    aiEnhanced: true
  };
}

module.exports = {
  getModel,
  llmErrorText,
  analyzeJobAI,
  polishResumeAI,
  generateQuestionsAI,
  evaluateAnswerAI
};
