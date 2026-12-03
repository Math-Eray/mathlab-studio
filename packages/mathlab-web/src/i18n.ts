/**
 * Minimal i18n: English strings are the keys; Chinese is the default display language.
 * Model-generated content (proofs, reviews, papers) is never translated — only the app chrome.
 * Technical names (Lean, SymPy, provider ids, model ids, hashes) stay in English on purpose.
 */
export type Lang = 'zh' | 'en';
let current: Lang = (typeof localStorage !== 'undefined' && (localStorage.getItem('lang') as Lang)) || 'zh';
export const getLang = (): Lang => current;
export const setLang = (l: Lang) => { current = l; localStorage.setItem('lang', l); document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en'; };

const ZH: Record<string, string> = {
  // shell & navigation
  'MathLab Studio': 'MathLab Studio', 'Overview': '总览', 'New research': '新建研究', 'Settings': '设置', 'Projects': '研究项目',
  'No research yet.': '还没有研究。', 'local-first · loopback': '本地优先 · 仅本机访问', 'Toggle theme': '切换深浅色', 'Language': '语言',
  // research states
  CREATED: '已创建', PLANNING: '规划中', LITERATURE_RESEARCH: '文献调研', WAITING_FOR_LITERATURE: '等待文献', FORMALIZING_PROBLEM: '形式化命题',
  PARALLEL_PROVING: '并行求证', CANDIDATE_SELECTION: '候选证明筛选', COUNTEREXAMPLE_SEARCH: '反例搜索', ADVERSARIAL_REVIEW: '对抗性审稿',
  PROOF_REPAIR: '证明修复', LEMMA_PROVING: '引理证明', LEMMA_REVIEW: '引理审稿', FORMAL_VERIFICATION: 'Lean 形式化验证', MANUSCRIPT_GENERATION: '撰写论文', FINAL_REVIEW: '三模型终审',
  NOVELTY_AUDIT: '原创性审核', WAITING_FOR_HUMAN: '等待你处理', READY_FOR_EXPORT: '准备导出', COMPLETED: '已完成', PARTIAL_RESULT: '部分成果',
  STAGNATED: '停滞', REFUTED: '已证伪', PAUSED: '已暂停', FAILED: '失败', BUDGET_EXCEEDED: '超出预算',
  // overview
  'Every result below is labelled by how it was established — kernel-checked, AI-reviewed, or unverified.': '每个结果都标注了它是怎么得出的：Lean 内核验证、AI 审稿通过，还是尚未验证。',
  'Active research': '进行中', '{n} running now': '{n} 个正在运行', 'Needs you': '需要你处理', 'paused or waiting': '已暂停或等待中',
  'Completed': '已完成', 'passed every configured gate': '通过了所有设定的关卡', 'Refuted': '已证伪', 'verified counterexample': '找到并验证了反例',
  'Partial / stagnated': '部分成果 / 停滞', 'partial packages exported': '已导出部分成果包', 'Research projects': '研究项目', '{n} total': '共 {n} 个',
  'Title': '标题', 'State': '状态', 'Mode': '模式', 'Round': '轮次', 'Updated': '更新时间', 'No research yet': '还没有研究',
  'Start with a precise statement. MathLab freezes it, hashes it and never lets a model change it.': '先写一个精确的命题。MathLab 会把它冻结并计算哈希，任何模型都不能改动它。',
  'Strict formal': '严格形式化', 'Exploratory': '探索模式', 'Model availability': '模型可用性', 'live health checks': '实时连通性检查', 'Manage': '管理',
  'Checking providers…': '正在检查各模型…', 'automation not allowed by vendor policy': '厂商政策不允许自动化调用', 'Recent activity': '最近动态', 'Quiet.': '暂无动态。',
  // new research
  'The statement is frozen and hashed at creation. Models may restate it, never replace it.': '命题在创建时就被冻结并计算哈希。模型可以复述它，但不能替换它。',
  'Problem': '问题', 'Statement (natural language and LaTeX)': '命题（自然语言 + LaTeX）', 'e.g. Sum of the first n odd numbers': '例如：前 n 个奇数之和',
  'Rendered preview': '渲染预览', 'Nothing to render yet.': '还没有内容可预览。', 'Research mode': '研究模式',
  'Unformalized drafts allowed, clearly labelled UNFORMALIZED.': '允许未形式化的草稿，会明确标注为 UNFORMALIZED（未形式化）。',
  'A Lean 4 kernel check of the locked statement is required to finish.': '必须让 Lean 4 内核验证锁定的命题，才能完成研究。',
  'Create and start': '创建并开始', 'Create only': '只创建', 'Billing mode': '计费模式', 'subscription': '订阅', 'hybrid': '混合', 'api': 'API', 'manual': '手动',
  'Paid API fallback is always off. A slot that cannot run pauses its node with the reason and a fix — it is never replaced by another model.': '永远不会自动切换到付费 API。某个角色跑不了时，对应节点会暂停并说明原因和解决办法，绝不会换别的模型顶替。',
  'Budget': '预算', 'Agent roster': '角色分工', 'from Settings': '来自设置', 'model': '模型',
  'max rounds': '最多轮次', 'max model calls': '最多模型调用次数', 'max parallel solvers': '最多并行求解者', 'stagnation threshold': '停滞阈值', 'max repair attempts': '最多修复次数',
  'resumed': '已恢复', 'paused by user': '由你暂停', 'cancelled by user': '由你取消', 'approved by user': '已由你批准',
  // research header & actions
  'Loading…': '加载中…', 'at': '停在', 'Start': '开始', 'Resume': '继续', 'Pause': '暂停', 'Cancel': '取消', 'Export': '导出',
  'Cancel this research? A partial package will be exported.': '确定取消这项研究吗？会导出一个部分成果包。',
  'round': '轮次', 'model calls': '模型调用', 'tokens': 'token', 'open issues': '未解决问题', 'stagnation': '停滞计数',
  workflow: '工作流', agents: 'Agent', proof: '证明', reviews: '审稿', verification: '验证', literature: '文献', memory: '记忆', paper: '论文', events: '事件',
  // waiting bar
  'Ready for your decision': '等你做决定', 'A model slot is unavailable': '有一个模型角色暂时不可用', 'Waiting for you': '等待你处理', 'resets': '恢复时间',
  'Approve export': '批准导出', 'Reject (partial package)': '拒绝（导出部分成果包）', 'Show & copy prompt': '查看并复制提示词',
  'Paste the answer (JSON) from a fresh conversation…': '把新对话里得到的答案（JSON）粘贴到这里…',
  'Exact model shown in the app (e.g. Gemini 4 Neon, thinking high)': '应用里显示的确切模型（例如 Gemini 4 Neon，思考档位 high）',
  'Import': '导入', 'Skip slot': '跳过该角色', 'Check inbox now': '立即检查收件箱',
  'Request emailed to your Muse — MathLab checks the inbox every 2 minutes and resumes automatically.': '请求已发到你的 Muse 邮箱。MathLab 每 2 分钟查一次收件箱，收到回信会自动继续。',
  'Skip {slot}? The result will not meet the strict independence/triple-review conditions.': '跳过 {slot}？结果将不满足严格的独立性 / 三方终审条件。',
  // workflow graph
  'Research Planner': '研究规划', 'Literature': '文献调研', 'Muse handoff': 'Muse 交接', 'Formalize statement': '命题形式化', 'Parallel research': '并行研究',
  'Candidate proofs': '候选证明', 'Counterexample search': '反例搜索', 'Adversarial review': '对抗性审稿', 'Proof repair': '证明修复', 'Lean verification': 'Lean 验证',
  'Manuscript': '论文', 'Triple review': '三模型终审', 'Novelty audit': '原创性审核', 'Human approval': '人工批准', 'Research export': '成果导出',
  'traversed': '已走过', 'rollback': '回退', 'current': '当前', 'node': '节点', 'No runs recorded for this node yet.': '这个节点还没有运行记录。',
  'provider / model': '服务 / 模型', 'effort': '推理档位', 'attempts · tokens': '尝试次数 · token', 'duration': '耗时', 'Transitions': '状态转换',
  'Click a node to inspect its runs.': '点击节点查看它的运行记录。',
  // agents
  'provider': '服务', 'model (configured)': '模型（配置）', 'model (reported)': '模型（实际返回）', 'session': '会话', 'calls · tokens': '调用次数 · token',
  'last run': '最近运行', 'plan usage': '订阅用量', 'Skipped by user:': '已被你跳过：', 'manual / user-chosen': '手动 / 由你选择',
  "Working… only the provider's visible output is shown, never hidden reasoning.": '运行中…这里只显示模型可见的输出，不会显示隐藏的推理过程。',
  'Tool agents': '工具 Agent', 'kernel-checked': '内核已验证', '{n} attempt(s)': '已尝试 {n} 次', 'SymPy / Z3 runs': 'SymPy / Z3 运行次数',
  'Literature searches': '文献检索次数', 'tool executions': '工具执行次数',
  // proof explorer
  'No proof structure yet': '还没有证明结构', 'Lemmas and steps appear here once a solver returns a candidate.': '求解者给出候选证明后，引理和证明步骤会显示在这里。',
  'verified': '已验证', 'reviewed / verifying': '已审稿 / 验证中', 'unproved': '未证明', 'error': '有错误', 'not started': '未开始', 'hide superseded': '隐藏已被替代的', 'Candidate': '候选证明',
  'Proof': '证明', 'Justification': '理由', 'Dependencies': '依赖', '(selected)': '（当前选用）',
  'Select a node to see its statement, proof, dependencies and verification history.': '选择一个节点，查看它的命题、证明、依赖和验证记录。',
  // reviews
  'Independent final review': '独立终审', 'manuscript': '论文', 'superseded — not counted': '已被新版本替代，不计入', 'strict triple pass': '严格三方通过',
  '{n}/3 pass': '{n}/3 通过', 'Adversarial reviews': '对抗性审稿', 'No reviews yet': '还没有审稿', 'coverage:': '覆盖范围：', 'Repair:': '修复要求：', '(model said {v})': '（模型原判 {v}）',
  // verification
  'statement aligned (independent check)': '命题对齐（独立检查）', 'aligned': '已对齐', 'needs confirmation': '需要你确认', 'kernel check': '内核检查', 'PASSED': '通过',
  'not yet ({n} attempts)': '尚未通过（已试 {n} 次）', 'not run': '未运行', 'toolchain': '工具链', 'axioms': '依赖公理', 'isolation': '隔离方式',
  'Locked statement': '锁定的命题', 'Accepted proof': '通过验证的证明', 'Attempts': '尝试记录', '(no output)': '（无输出）', 'Open proof obligations': '待完成的证明义务',
  'obligation': '证明义务', 'lemma': '引理', 'No candidate selected yet.': '还没有选定候选证明。',
  'None declared by the selected candidate (declarations are model claims until reviewed or verified).': '当前候选证明没有声明未完成项（这类声明在审稿或验证前只是模型的说法）。',
  'Sandboxed computations': '沙箱计算', 'exact evidence for the computed cases only — never a proof': '只对算过的情形给出精确证据，不能当作证明',
  'No computations yet.': '还没有计算。',
  // literature
  'No literature yet': '还没有文献', 'Filter by title, DOI, arXiv id…': '按标题、DOI 或 arXiv 编号筛选…', 'Identifier': '编号', 'Source': '来源', 'Access': '获取情况',
  'full text': '全文', 'abstract only': '仅摘要', 'no access': '无法访问',
  // memory
  working: '工作记忆', semantic: '语义知识', failure: '失败记录', episodic: '事件日志', procedural: '研究策略', checkpoints: '检查点',
  'Search this layer…': '在这一层中搜索…', 'Nothing in this layer yet': '这一层还没有内容', 'source:': '来源：', 'reason:': '原因：', 'retry if:': '重试条件：',
  // paper
  'No manuscript yet': '还没有论文', 'A manuscript is written only after the proof passes adversarial review (and Lean, in strict mode).': '证明通过对抗性审稿（严格模式下还要通过 Lean）之后才会写论文。',
  'frozen': '已冻结', 'PDF not built': 'PDF 未生成', 'Tectonic compiles the frozen LaTeX inside the sandbox; see build.log in the artifacts.': 'Tectonic 会在沙箱里编译冻结的 LaTeX；详情见产出文件中的 build.log。',
  // events
  'live': '实时', 'disconnected': '已断开', 'append-only, hash-chained log': '只追加、带哈希链的日志', 'filter type or node…': '按类型或节点筛选…',
  // settings
  "Sign-in always happens in the vendor's own CLI. MathLab never sees or stores subscription credentials.": '登录始终在各厂商自己的 CLI 里完成，MathLab 不会看到或保存你的订阅凭证。',
  'Re-check providers': '重新检查', 'Providers': '模型服务', 'capabilities are verified at runtime, never assumed': '能力以实际运行检测为准，不做假设',
  'structured': '结构化输出', 'resume': '可恢复会话', 'Sign-in help': '登录帮助', 'Default billing mode': '默认计费模式',
  'Subscription mode refuses any paid-API slot. Hybrid mode only uses API billing on slots you explicitly set to API.': '订阅模式会拒绝任何付费 API 角色；混合模式只在你明确设为 API 的角色上按量计费。',
  'API keys': 'API 密钥', 'stored in the OS credential store': '保存在系统钥匙串里', 'paste key — never logged or shown again': '粘贴密钥，不会记录到日志，也不会再显示',
  'Store': '保存', 'present': '已保存', 'none': '无', 'Stored in the macOS Keychain.': '已保存到 macOS 钥匙串。',
  'Default agent roster': '默认角色分工', 'per-research copies are editable at creation': '每项研究在创建时都可以单独修改',
  'Tool permissions': '工具权限', 'the orchestrator invokes tools; models can only request them': '工具由调度器调用，模型只能提出请求',
  'network': '可联网', 'no network': '禁止联网',
  'macOS: Seatbelt sandbox — no network, writes only in the job directory, credential directories unreadable.': 'macOS 上使用 Seatbelt 沙箱：禁止联网、只能写入任务目录、凭证目录不可读。',
  'Workspace': '工作区', 'Gemini via Antigravity CLI (agy)': '通过 Antigravity CLI（agy）使用 Gemini', 'risk accepted {d}': '已于 {d} 接受风险', 'off': '关闭',
  'Revoke and disable agy': '撤销并停用 agy', 'I understand and accept the account risk': '我了解并接受账号风险', 'Enable agy': '启用 agy',
  'Muse by email': 'Muse 邮件联动', 'on': '已开启', 'off — manual handoff': '关闭（手动交接）', 'Muse address': 'Muse 地址', 'Your address': '你的邮箱',
  'Send / read via': '收发方式', 'Gmail (IMAP/SMTP, app password)': 'Gmail（IMAP/SMTP，应用专用密码）', 'macOS Mail.app (no password)': 'macOS 邮件 App（不需要密码）',
  'App password': '应用专用密码', 'stored in Keychain — paste to replace': '已存入钥匙串，粘贴新的可替换', 'App password stored in the Keychain.': '应用专用密码已存入钥匙串。',
  'Send requests to Muse automatically': '自动把请求发给 Muse', 'Save': '保存', 'Test connection': '测试连接',
  'Checked inbox: {n} reply(ies) imported': '已检查收件箱：导入了 {n} 封回信', 'OK': '成功', 'Failed': '失败', 'Gemini API': 'Gemini API', 'OpenAI API': 'OpenAI API', 'Meta Model API (Muse)': 'Meta Model API（Muse）',
};

/** Translate an English UI string; `{name}` placeholders are filled from `vars`. */
export function t(en: string, vars?: Record<string, string | number>): string {
  let s = current === 'zh' ? (ZH[en] ?? en) : en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
const STATE_LABELS: Record<string, string> = {
  CREATED: 'Created', PLANNING: 'Planning', LITERATURE_RESEARCH: 'Literature research', WAITING_FOR_LITERATURE: 'Waiting for literature',
  FORMALIZING_PROBLEM: 'Formalizing the statement', PARALLEL_PROVING: 'Parallel proving', CANDIDATE_SELECTION: 'Candidate selection',
  COUNTEREXAMPLE_SEARCH: 'Counterexample search', ADVERSARIAL_REVIEW: 'Adversarial review', PROOF_REPAIR: 'Proof repair',
  LEMMA_PROVING: 'Lemma proving', LEMMA_REVIEW: 'Lemma review', FORMAL_VERIFICATION: 'Lean verification', MANUSCRIPT_GENERATION: 'Writing the paper',
  FINAL_REVIEW: 'Final review', NOVELTY_AUDIT: 'Novelty audit', WAITING_FOR_HUMAN: 'Waiting for you', READY_FOR_EXPORT: 'Ready for export',
  COMPLETED: 'Completed', PARTIAL_RESULT: 'Partial result', STAGNATED: 'Stagnated', REFUTED: 'Refuted', PAUSED: 'Paused', FAILED: 'Failed',
  BUDGET_EXCEEDED: 'Budget exceeded',
};
export const stateLabel = (state: string): string => (current === 'zh' ? ZH[state] : STATE_LABELS[state]) ?? state;
