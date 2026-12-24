const store = require('../../utils/store');
const ai = require('../../utils/ai');
const llm = require('../../utils/llm');
const util = require('../../utils/util');

const TYPE_LABEL = {
  '开场': '开场介绍',
  '专业面': '专业能力',
  '项目面': '项目深挖',
  '场景面': '场景应变',
  '综合面': '综合素质',
  '压力面': '压力测试',
  '反问': '反问环节'
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

Page({
  data: {
    ready: false,
    preparing: false,
    questionSource: '',
    mode: 'text',
    isText: true,
    isVoice: false,
    isVideo: false,
    round: 1,
    roundText: '一面 · 专业面',
    job: null,
    user: null,
    total: 0,
    currentIndex: 0,
    currentQ: null,
    typeLabel: '',
    progressText: '',
    progressPct: 0,
    chat: [],
    answerText: '',
    recording: false,
    recorded: false,
    recordSec: 0,
    recordTime: '00:00',
    callSec: 0,
    callTime: '00:00',
    cameraError: false,
    showFeedback: false,
    lastEval: null,
    submitting: false,
    waveBars: [1, 2, 3, 4, 5, 6, 7],
    scrollTop: 0
  },

  async onLoad(options) {
    let user = store.getCurrentUser();
    if (!user) {
      try {
        user = await store.refresh();
      } catch (e) {
        user = store.getCurrentUser();
      }
    }
    if (!user) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    const mode = ['text', 'voice', 'video'].indexOf(options.mode) >= 0 ? options.mode : 'text';
    const round = Number(options.round) === 2 ? 2 : 1;
    let job = options.jobId ? store.getJob(options.jobId) : null;
    if (!job && user.targetJobId) job = store.getJob(user.targetJobId);
    if (!job) {
      const jobs = store.listJobs();
      job = jobs[0] || null;
    }
    if (!job) {
      wx.showToast({ title: '暂无可面试的岗位', icon: 'none' });
      setTimeout(() => { wx.navigateBack(); }, 800);
      return;
    }
    const baseQuestions = ai.generateQuestions(user, job, round);
    this.user = user;
    this.job = job;
    this.questions = baseQuestions;
    this.answers = [];
    this.startedAt = Date.now();

    this.setData({
      preparing: true,
      mode,
      isText: mode === 'text',
      isVoice: mode === 'voice',
      isVideo: mode === 'video',
      round,
      roundText: round === 2 ? '二面 · 综合面' : '一面 · 专业面',
      job: { id: job.id, title: job.title, company: job.company },
      user: { name: user.name, avatar: user.avatar || user.name.slice(0, 1) },
      total: baseQuestions.length
    });

    this.setupRecorder();
    if (mode === 'video') {
      wx.authorize({
        scope: 'scope.camera',
        fail: () => { this.setData({ cameraError: true }); }
      });
    }

    let questions = baseQuestions;
    let source = 'local';
    if (baseQuestions.length) {
      try {
        const aiQuestions = await llm.generateQuestionsAI(user, job, round, baseQuestions);
        if (aiQuestions && aiQuestions.length) {
          questions = aiQuestions;
          source = 'llm';
        }
      } catch (e) {
        questions = baseQuestions;
        source = 'local';
      }
    }
    this.questions = questions;
    this.setData({
      preparing: false,
      ready: true,
      questionSource: source,
      total: questions.length,
      currentIndex: 0,
      currentQ: questions[0],
      typeLabel: TYPE_LABEL[questions[0].type] || '面试提问',
      progressText: `1 / ${questions.length}`,
      progressPct: Math.round((1 / questions.length) * 100),
      chat: mode === 'text' ? [{ id: 'c1', role: 'ai', text: questions[0].text, type: questions[0].type }] : []
    });
    this.startTimer();
  },

  onUnload() {
    this.clearTimer();
    if (this.recorder && this.data.recording) {
      try { this.recorder.stop(); } catch (e) {}
    }
  },

  startTimer() {
    this.callSec = 0;
    this.recordSec = 0;
    this.timer = setInterval(() => {
      this.callSec += 1;
      const patch = { callSec: this.callSec, callTime: util.formatDuration(this.callSec) };
      if (this.data.recording) {
        this.recordSec += 1;
        patch.recordSec = this.recordSec;
        patch.recordTime = util.formatDuration(this.recordSec);
      }
      this.setData(patch);
    }, 1000);
  },

  clearTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  },

  setupRecorder() {
    if (this.data.mode === 'text') return;
    const rm = wx.getRecorderManager();
    this.recorder = rm;
    rm.onStart(() => {
      this.recordSec = 0;
      this.setData({ recording: true, recorded: false, recordSec: 0, recordTime: '00:00' });
    });
    rm.onStop((res) => {
      const duration = this.recordSec;
      this.setData({ recording: false, recorded: true, recordPath: (res && res.tempFilePath) || '' });
      if (this.pendingSubmit) {
        this.pendingSubmit = false;
        this.doSubmit(true);
      }
    });
    rm.onError(() => {
      this.setData({ recording: false });
      this.pendingSubmit = false;
      wx.showToast({ title: '录音失败，请检查麦克风权限', icon: 'none' });
    });
  },

  toggleRecord() {
    if (this.data.showFeedback) return;
    if (this.data.recording) {
      this.stopRecord();
      return;
    }
    wx.authorize({
      scope: 'scope.record',
      success: () => {
        this.setData({ recorded: false, recordSec: 0, recordTime: '00:00' });
        this.recordSec = 0;
        this.recorder.start({ duration: 180000, sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000, format: 'mp3' });
      },
      fail: () => {
        wx.showModal({
          title: '需要麦克风权限',
          content: '语音作答需要使用麦克风，请在设置中开启录音权限。',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) wx.openSetting();
          }
        });
      }
    });
  },

  stopRecord() {
    if (!this.data.recording || !this.recorder) return;
    try { this.recorder.stop(); } catch (e) {}
  },

  onCameraError() {
    this.setData({ cameraError: true });
  },

  onAnswerInput(e) {
    this.setData({ answerText: (e && e.detail && e.detail.value) || '' });
  },

  onAnswerBlur(e) {
    const val = e && e.detail && typeof e.detail.value === 'string' ? e.detail.value : null;
    if (val !== null && val !== this.data.answerText) this.setData({ answerText: val });
  },

  submitAnswer() {
    if (this.data.submitting || this.data.showFeedback) return;
    if (this.data.recording) {
      this.pendingSubmit = true;
      this.stopRecord();
      return;
    }
    this.doSubmit();
  },

  async doSubmit(forceRecorded) {
    const q = this.data.currentQ;
    const mode = this.data.mode;
    const text = (this.data.answerText || '').trim();
    const dur = this.recordSec || 0;
    const recorded = forceRecorded === true || this.data.recorded;

    if (q.type !== '反问') {
      if (mode === 'text') {
        // 只要有非空文字即可提交，回答过短由评估环节给出低分与建议，不再拦截
        if (!text) {
          wx.showToast({ title: '请先输入你的回答', icon: 'none' });
          return;
        }
      } else {
        if (!recorded) {
          wx.showToast({ title: '请先点击录音完成作答', icon: 'none' });
          return;
        }
        if (dur < 2) {
          wx.showToast({ title: '录音时间太短，请完整作答', icon: 'none' });
          return;
        }
      }
    } else if (mode === 'text' && text.length === 0) {
      wx.showToast({ title: '可以输入你想问面试官的问题，或填「暂无问题」', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });
    let ev;
    if (mode !== 'text' && !text && recorded) {
      // 仅语音、未补充文字要点：按作答时长给出基础分并明确提示
      const score = clamp(52 + Math.round(Math.min(dur, 90) / 4), 55, 76);
      ev = {
        score,
        hit: [],
        missing: (q.keywords || []).slice(0, 3),
        strengths: [`完成了 ${dur} 秒的语音作答，敢于开口表达`],
        weaknesses: ['未补充文字要点，无法评估回答内容的覆盖度'],
        suggestion: '建议在语音作答后，用 1-2 句话补充关键要点，AI 可给出更精准的评分与改进建议。',
        wordCount: 0,
        duration: dur
      };
    } else if (q.type === '反问') {
      ev = ai.evaluateAnswer(q, text, dur);
    } else {
      try {
        ev = await llm.evaluateAnswerAI(q, text, dur);
      } catch (e) {
        ev = ai.evaluateAnswer(q, text, dur);
      }
    }

    this.answers.push({
      qid: q.id,
      text,
      duration: dur,
      score: ev.score,
      evaluation: ev,
      audioPath: this.data.recordPath || '',
      recorded
    });

    const patch = {
      showFeedback: true,
      lastEval: ev,
      submitting: false
    };
    if (mode === 'text') {
      const chat = this.data.chat.concat([{ id: 'c' + (this.data.chat.length + 1), role: 'me', text: text || '（语音作答）', type: '' }]);
      patch.chat = chat;
      patch.scrollTop = chat.length * 260;
    }
    this.setData(patch);
  },

  nextQuestion() {
    const nextIndex = this.data.currentIndex + 1;
    if (nextIndex >= this.questions.length) {
      this.finish();
      return;
    }
    const q = this.questions[nextIndex];
    const patch = {
      currentIndex: nextIndex,
      currentQ: q,
      typeLabel: TYPE_LABEL[q.type] || '面试提问',
      progressText: `${nextIndex + 1} / ${this.questions.length}`,
      progressPct: Math.round(((nextIndex + 1) / this.questions.length) * 100),
      answerText: '',
      recorded: false,
      recordSec: 0,
      recordTime: '00:00',
      recordPath: '',
      showFeedback: false,
      lastEval: null
    };
    if (this.data.mode === 'text') {
      const chat = this.data.chat.concat([{ id: 'c' + (this.data.chat.length + 1), role: 'ai', text: q.text, type: q.type }]);
      patch.chat = chat;
      patch.scrollTop = chat.length * 300;
    }
    this.recordSec = 0;
    this.setData(patch);
  },

  hangup() {
    const answered = this.answers.length;
    wx.showModal({
      title: '结束面试',
      content: answered ? `已作答 ${answered} 题，结束后将生成面试报告。确定结束吗？` : '还没有作答任何题目，确定退出面试吗？',
      confirmText: answered ? '结束并生成报告' : '退出',
      success: (res) => {
        if (!res.confirm) return;
        if (answered) this.finish();
        else {
          this.clearTimer();
          wx.navigateBack();
        }
      }
    });
  },

  async finish() {
    if (this.finishing) return;
    this.finishing = true;
    const summary = ai.buildInterviewSummary(this.questions, this.answers);
    const now = Date.now();
    const interview = {
      userId: this.user.id,
      userName: this.user.name,
      jobId: this.job.id,
      jobTitle: this.job.title,
      company: this.job.company,
      round: this.data.round,
      mode: this.data.mode,
      questions: this.questions,
      answers: this.answers,
      summary,
      score: summary.score,
      status: 'completed',
      createdAt: this.startedAt,
      finishedAt: now
    };
    try {
      const saved = await store.saveInterview(interview);
      this.clearTimer();
      wx.redirectTo({ url: '/pages/interview-report/interview-report?id=' + saved.id });
    } catch (e) {
      this.finishing = false;
      wx.showToast({ title: e.message || '保存面试记录失败，请稍后重试', icon: 'none' });
    }
  }
});
