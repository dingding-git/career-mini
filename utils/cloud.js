// 云服务客户端：全局唯一实例，供登录、数据库与 AI 能力共用
const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram');
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics');

// 以下配置来自你自己的云服务开通结果（publicConfig），可在 WorkBuddy 云服务面板查看
// 注意：仓库里只保留占位符，请勿把真实的 publishableKey 提交到公开仓库
const publicConfig = {
  endpoint: 'https://mp-api.app.workbuddy.host',
  // TODO: 运行前替换为形如 wbpk_xxxxxxxx_xxxxxxxx 的真实 publishableKey
  publishableKey: 'YOUR_PUBLISHABLE_KEY'
};

const cloud = createMiniProgramWorkBuddyCloud({
  endpoint: publicConfig.endpoint,
  publishableKey: publicConfig.publishableKey,
  wx: createDiagnosticWx(wx)
});

module.exports = { cloud };
