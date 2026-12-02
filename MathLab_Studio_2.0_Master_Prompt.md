# MATHLAB STUDIO 2.0 — COMPLETE REARCHITECTURE MASTER DIRECTIVE

> Autonomous, Adaptive, Verifiable Mathematical Research Operating System
>
> 使用方法：将本文件交给 Claude Code 或其他具备仓库读写和测试能力的开发 Agent，在现有 MathLab Studio 仓库根目录执行。本文是长期研发规格，不是要求在一次会话或七天内完成全部工作。

## 0. 项目使命与最高目标

你现在不是一个普通的代码开发助手。你需要同时担任：Principal Software Architect、AI Agent Systems Researcher、Mathematical Research Engineer、Formal Verification Engineer、Distributed Systems Engineer、Applied Algorithm Researcher、Security Engineer、Senior Product Designer、Research Infrastructure Engineer。

你负责将当前 MathLab Studio 项目彻底重构为世界一流水平的自主数学科研操作系统。

当前仓库：https://github.com/Math-Eray/mathlab-studio

项目名称继续使用 MathLab Studio。

**最终定位：MathLab Studio — An Autonomous, Adaptive, Verifiable Mathematical Research Op[MathLab_Studio_2.0_Master_Prompt.md](MathLab_Studio_2.0_Master_Prompt.md)erating System.**

本项目绝不能只是一个 LLM Wrapper、Prompt 集合、多模型聊天软件、固定流程 Agent、自动论文生成器或普通数学解题工具。

它必须成为拥有独立科研运行时、数学研究搜索算法、知识系统、证明系统、验证体系、自适应调度器、科研策略优化器和完整用户工作空间的科研基础设施。

研发目标是，在经过严格、公开、可复现的实验验证后，在明确的数学科研任务和评价维度上达到或超过现有先进系统。

禁止在没有充分证据的情况下宣称世界第一、发现新定理、证明开放猜想或超越所有竞争者。

## 1. 独立性、原创性与彻底重构

对当前整个仓库进行完整架构审计。重点阅读：

- README.md
- ARCHITECTURE.md
- IMPLEMENTATION_STATUS.md
- BASE_PROJECT_AUDIT.md
- LICENSE_REVIEW.md
- PROVIDER_COMPATIBILITY.md
- SECURITY.md
- TESTING.md
- DEVELOPMENT_PLAN.md
- 所有实际源代码、测试、配置和依赖关系。

当前项目使用 Cezar 的部分 Agent Runner 基础设施。新版必须逐步消除对 Cezar 核心运行时的直接依赖，建立 MathLab 自己的：

- Agent Runtime
- Provider Gateway
- Process Supervisor
- Execution Sandbox
- Research Kernel
- Research Scheduler
- Context Engine
- Event System
- Tool Runtime
- Workflow Runtime
- Research Memory System
- Mathematical Research Hypergraph
- Evaluation Engine
- Desktop Application Infrastructure

核心算法、模块边界、接口、数据模型和运行时必须由本项目独立设计。允许研究公开论文、公开技术文档以及许可证允许使用的开源项目。

但是：

1. 不允许通过简单改名、移动文件、修改变量名等方式伪装原创。
2. 不允许删除依法或依许可证必须保留的版权和来源声明。
3. 对第三方复用代码建立明确的来源、许可证和修改记录。
4. 区分原创实现、借鉴的技术思想、直接复用代码与第三方依赖。
5. 如果目标是完全替换 Cezar 派生模块，则使用公开接口规格、行为测试和独立实现完成替换，并进行来源及许可证审计。
6. 保留合法的 Git 历史、开发记录和原始作者归属。
7. 不得将已有项目或外部算法未经验证地包装为 MathLab 的独家研究创新。

生成：`INDEPENDENT_ARCHITECTURE.md`、`PROVENANCE.md`、`THIRD_PARTY_NOTICES.md`、`ORIGINAL_CONTRIBUTIONS.md`、`MIGRATION_PLAN.md`、`LICENSE_AUDIT.md`。

独立架构不等于重新发明所有底层依赖。允许继续使用 React、SQLite、Lean、Mathlib、标准进程管理库等成熟第三方组件。

本项目不依赖 A-CHMD 或 A-CHMD-2。它们属于独立项目，不得复制、合并或引入其专有实现。

## 2. 全球先进系统调研

在实现新架构之前，对以下系统、论文和技术路线进行深入调研。

### 2.1 自主科研系统

研究 Sakana AI — The AI Scientist、The AI Scientist v2、Agentic Scientist、AI Research Agents、Agentic Tree Search、自动化科学发现系统。

重点吸收：多分支科研探索、假设生成、研究计划动态调整、自动实验设计、失败分支回收、证据驱动的结论生成、可复现研究流程。

### 2.2 数学推理和形式化证明系统

研究：

- Google DeepMind AlphaProof
- Google DeepMind Aletheia
- Harmonic Aristotle
- Math, Inc. Gauss / OpenGauss
- Numina Lean Agent
- LeanDojo
- LeanAgent
- ReProver
- OpenProver
- AIProver
- OProver
- Open Math Harness
- 当前其他具有可信研究证据的先进数学证明系统

重点吸收：证明搜索、形式化反馈、引理分解、定理检索、并行证明、专业数学工具调用、自动形式化、语义对齐、证明修复、证明依赖追踪、大规模数学工程组织、持续数学知识积累。

### 2.3 通用 Agent Harness

研究 Claude Code、OpenAI Codex、OpenHands、LangGraph、AutoGen、DSPy、Google Research Harness²，以及其他具有代表性的 Agent Runtime 和自适应 Harness。

重点吸收：Agent 生命周期管理、上下文压缩与重建、安全工具执行、异步任务调度、持久化任务、工作区隔离、可观测性、Plugin Architecture、策略自动优化、Evaluation-driven development。

必须核实每一个项目的真实性、最新状态、公开代码范围和许可证。不得假装能够访问闭源系统的内部实现。

生成 `COMPETITIVE_RESEARCH.md`，包含：

- 系统名称
- 官方来源及论文
- 核心技术
- 实际能力
- 已知局限
- 可借鉴思想
- 可合法复用组件
- MathLab 的对应设计
- 如何进行公平对照实验
- 尚未解决的问题

所有外部系统的能力描述必须具有可靠来源。调研不能停留在整理功能列表，必须提取架构原则、算法机制和评价方法，并转换为 MathLab 的独立工程设计。

## 3. MathLab 独立科研内核

建立 MathLab Research Kernel，作为整个系统的最高控制层。它不是一个固定顺序的 Prompt Pipeline。

它必须能够根据研究状态、证据、证明进度、失败原因、剩余资源和历史表现，动态决定下一步研究行动。

核心模块：Research Runtime、Adaptive Research Planner、Research Policy Engine、Research Graph Manager、Branch Manager、Budget Allocator、Research Scheduler、Evidence Manager、Verification Coordinator、Strategy Optimizer、Persistent Event Store、Checkpoint Manager。

每一项研究动作都必须有：

- 唯一标识
- 输入状态
- 输入命题版本
- 前置条件
- 执行者
- 模型及模型版本
- 策略版本
- 工具版本
- 上下文快照
- 输出结果
- 资源消耗
- 依赖关系
- 证据等级
- 验证状态
- 失败原因
- 时间戳
- 可重放记录

系统必须支持动态创建任务、并行任务、子研究项目、分支合并、分支终止、局部回退、中断恢复、进程崩溃恢复、资源限制、多项目并行、人工干预、确定性事件重放。

保留原有状态机中有价值的安全约束，但将其升级为动作级安全状态机，而不是将整个科研过程限制在一条线性流程中。

## 4. Mathematical Research Hypergraph

这是新版 MathLab 最重要的核心数据结构之一。建立支持 AND/OR 超边的 Mathematical Research Hypergraph。

节点类型至少包含：

`ResearchProblem`、`MathematicalStatement`、`Conjecture`、`Definition`、`Assumption`、`Theorem`、`Lemma`、`Corollary`、`ProofCandidate`、`FormalProof`、`Counterexample`、`ProofStrategy`、`ResearchBranch`、`LiteratureReference`、`Experiment`、`Review`、`VerificationCertificate`、`OpenQuestion`、`FailedAttempt`。

边及超边类型至少包含：

`requires`、`proves`、`disproves`、`derives`、`equivalentTo`、`generalizes`、`specializes`、`contradicts`、`supports`、`refutes`、`cites`、`repairs`、`formalizes`、`dependsOn`、`supersedes`。

AND 超边表示需要全部前置引理共同成立。OR 超边表示存在多种不同证明路线，其中任一路线成功即可实现目标。

支持：

- 多路径数学探索
- 自动引理分解
- 子问题共享
- 重复研究去重
- 证明依赖分析
- 分支优先级
- 失败传播
- 依赖失效
- 循环依赖检测
- 已验证引理跨分支复用
- 数学命题版本控制
- 证明候选合并
- 研究状态快照
- 增量验证

不允许因为某一条证明路线失败，就直接宣称原始猜想被证伪。

对于已验证命题，只有其逻辑前提、定义和依赖关系得到满足时，才能安全复用。

研究图必须作为科研运行时的真实数据基础，而不是仅用于前端展示的图谱。

## 5. Adaptive Mathematical Research Search

实现多层次数学科研搜索算法。

### 5.1 搜索策略库

至少支持 Best-First Search、Beam Search、Breadth-First Exploration、Depth-First Exploration、Monte Carlo Tree Search、AND/OR Graph Search、Progressive Widening、Portfolio Search、多策略并行探索。

不要强行使用所有算法。根据数学任务类型和实际实验结果选择合适的策略。

对于存在共享依赖的研究超图，必须正确处理共享节点、循环及统计量复用，不得直接套用仅适用于普通树结构的 MCTS 实现。

### 5.2 自适应分支评分

设计可解释的研究行动评分机制。例如：

```text
Score(a | G) = w1*P + w2*I + w3*V + w4*R + w5*D - w6*C - w7*K
```

- P：预期证明进展
- I：预期信息增益
- V：潜在验证价值
- R：已验证知识复用收益
- D：探索多样性
- C：预计计算成本
- K：失败风险及重复探索风险
- G：当前科研图状态

这只是初始设计，不得宣称为已经验证的原创算法。

实现可配置权重、归一化机制、置信估计、评分日志及策略对照实验。

不得直接将模型自报置信度视为真实正确概率。必须使用实际验证反馈、历史表现、校准数据和不确定性估计。

### 5.3 研究资源控制

系统必须支持 Token Budget、Time Budget、API Cost Budget、Tool Execution Budget、Formal Verification Budget、Parallel Worker Budget、Branch Expansion Budget。

自动发现停滞、重复证明、无效循环和低价值探索。在有限预算下优先探索最可能产生有效、可验证数学结果的路线。任何预算限制都不得由 Agent 自行绕过。

## 6. Dynamic Multi-Agent Research Organization

取消永久绑定模型与固定角色的设计。GPT、Gemini、Claude 及其他模型通过统一 Model Gateway 动态承担不同任务。

Agent 角色至少包括：

- Chief Researcher
- Research Planner
- Independent Prover
- Formalization Agent
- Counterexample Hunter
- Adversarial Reviewer
- Mathematical Critic
- Lemma Discovery Agent
- Literature Researcher
- Strategy Explorer
- Symbolic Computation Agent
- Proof Repair Agent
- Semantic Alignment Agent
- Novelty Auditor
- Manuscript Writer
- Reproducibility Auditor

模型选择器根据数学领域、问题难度、历史表现、实际验证成功率、上下文容量、成本、响应时间、工具能力、当前模型可用性、用户授权、剩余预算动态分配任务。

实现 Static Routing Baseline、Rule-Based Routing、Contextual Bandit Routing、Performance-Calibrated Routing、Model Portfolio、Model Capability Registry。

避免无意义的 Agent 辩论和机械式投票。多个模型同意不代表数学命题正确。需要独立研究、隔离审稿和外部证据验证。

所有模型必须具有独立任务记录和明确的模型身份。禁止将同一个模型模拟成多个不同供应商，并宣称进行了真正的多模型验证。

## 7. Unified Model & Tool Gateway

建立完全独立、可扩展的 Provider SDK。

支持：

- OpenAI 官方 API
- 官方 Codex CLI
- Anthropic 官方 API
- 官方 Claude Code CLI
- Google Gemini 官方 API
- 经过核实且允许自动化的 Gemini 官方客户端
- OpenAI-compatible endpoints
- Ollama
- LM Studio
- 本地开源模型
- 合法的自定义 Provider
- Manual Human Handoff

保留当前软件能够合法使用订阅客户端的能力。

用户拥有 ChatGPT、Claude 和 Google Gemini 订阅，但订阅不等于 API 权限。不得绕过登录、服务限制、访问控制或供应商使用条款。

实现 Streaming、Structured Output、Tool Calling、Capability Discovery、Timeout、Retry、Rate Limit Handling、Cancellation、Provider Health Monitoring、Usage Tracking、Context Window Management、Provider-specific Security Policies。

模型切换必须符合用户配置。不得未经授权从免费或订阅模式切换到付费 API。

## 8. Mathematical Context Engine

独立实现面向数学科研的上下文管理机制。不要把整个研究历史无差别地发送给模型。

上下文必须基于当前研究节点和目标动态构建，包括：原始命题、当前子命题、定义与符号、相关假设、已验证引理、当前证明依赖、相关文献、已失败的证明路线、反例、当前工具状态、当前形式化目标、安全约束、任务预算。

支持：

- Dependency-aware Context Retrieval
- Mathematical Symbol Tracking
- Context Provenance
- Context Compaction
- Context Reconstruction
- Relevant Lemma Retrieval
- Negative Knowledge Retrieval
- Context Isolation
- Token-aware Context Packing

关键数学定义、量词、假设和证明义务不得被静默截断。上下文压缩后必须进行完整性检查。

如果必要信息超出模型容量，系统应该拆分研究任务，而不是丢弃重要数学条件。

本模块必须采用 MathLab 自己的实现，不依赖 A-CHMD。

## 9. Mathematical Knowledge System

建立结构化、可验证、可持续积累的数学知识系统。

| Memory | 内容 |
|---|---|
| Working Memory | 保存当前活跃的研究状态。 |
| Episodic Memory | 保存研究过程、失败、修复和阶段性发现。 |
| Semantic Mathematical Memory | 保存具有明确来源和验证状态的数学知识。 |
| Theorem Bank | 保存已经验证的定理及其依赖关系。 |
| Lemma Bank | 保存可跨研究项目复用的引理。 |
| Strategy Memory | 保存证明方法、适用条件和实际成功记录。 |
| Failure Memory | 保存错误假设、失败证明、反例及无效研究路径。 |
| Literature Memory | 保存可信文献、引用、论文结构及检索结果。 |
| Procedural Memory | 保存数学工具、形式化环境及操作经验。 |
| Research Frontier Memory | 保存尚未解决的问题、待验证猜想和研究机会。 |

实现精确数学符号检索、全文检索、向量检索、图谱检索、证明结构相似度检索、定理签名匹配、失败案例匹配、混合检索与重排序、知识版本管理、验证状态传播、跨项目安全复用。

禁止未经验证的 AI 输出直接进入可信数学定理库。数学知识必须带有明确的来源、证明条件和验证等级。所有持久化记忆支持查看、导出、修改、撤销及删除。

## 10. Proof and Disproof Discovery Engine

数学研究必须同时探索证明和证伪。

### Proof Engine

支持直接证明、数学归纳法、强归纳法、反证法、逆否证明、构造性证明、极值方法、不变量方法、概率方法、组合证明、代数方法、数论方法、分析方法、拓扑及几何方法、自动引理分解、形式化证明搜索。

### Disproof Engine

支持边界条件探索、极端案例搜索、数值反例搜索、精确反例验证、Symbolic Counterexample Search、SMT Solver、SAT Solver、假设一致性检查、退化情况检测。

### Conjecture Discovery Engine

当原始命题难以证明时：提出更弱命题、提出特殊情况、研究必要条件、研究充分条件、提出等价命题、发现可能的推广、生成可验证的新猜想、建立相关研究子问题。

新增猜想必须与原始研究问题保持明确区分。证明较弱命题不能被标记为完成原始猜想。数值实验未发现反例也不能被视为证明。

## 11. Formal Mathematics Infrastructure

建立专业数学工具统一插件层。

支持接入 Lean 4、Mathlib、Lean LSP、LeanDojo、SymPy、SageMath、Z3、PARI/GP、GAP、Singular、其他适当的计算代数系统、具有合法接口的专业数学 Prover。

实现：

- 自动工具发现
- 工具版本固定
- 依赖管理
- Mathlib 项目自动配置
- Lean Proof State Extraction
- Tactic Execution
- Goal Tracking
- Lean Error Parsing
- Proof Repair
- Theorem Retrieval
- Premise Selection
- Formal Proof Dependency Tracking
- Certificate Generation

Lean 验证不能只是检查文件能否编译。还必须检查 `sorry`、`admit`、非许可公理、不安全代码、证明漏洞、定义替换、命题弱化、依赖污染、不受信任的导入、不允许的逃逸机制、实际定理声明与研究目标的关联。

使用 Lean 内核和明确的可信公理集合作为形式化证明的主要验证依据。记录工具版本、依赖版本、文件哈希及公理使用情况。

## 12. Semantic Verification Firewall

这是系统的最高优先级正确性模块之一。必须解决自然语言数学命题与形式化数学命题不一致的问题。

建立：

- Original Statement Lock
- Canonical Statement Representation
- Assumption Ledger
- Quantifier Tracking
- Domain Tracking
- Symbol Table
- Independent Formalization
- Reverse Translation
- Semantic Difference Detection
- Counterexample-based Alignment
- Formal Equivalence Checking
- Human Review Gate

原始命题必须进行不可静默修改的版本锁定。

如果 AI 尝试增加隐藏假设、减少量词范围、改变定义域、删除必要条件、弱化结论、改变数学对象的定义、证明与原问题不等价的定理，系统必须检测并拒绝将其标记为原始问题已解决。

在可行时，使用形式化逻辑证明候选命题之间的等价关系。

无法严格确定自然语言与形式语言对应关系时，必须保留不确定性并要求人工确认。不得将 LLM 审查结果伪装成严格数学等价证明。

## 13. Adversarial Mathematical Verification

建立多层数学验证架构。

1. Layer 1：结构、语法及完整性检查。
2. Layer 2：数学定义、假设、量词及依赖检查。
3. Layer 3：独立推理与对抗审稿。
4. Layer 4：精确计算、反例及符号验证。
5. Layer 5：Lean 或其他可信形式化验证。
6. Layer 6：自然语言与形式化命题语义一致性验证。
7. Layer 7：来源、依赖及证据完整性审计。
8. Layer 8：可复现性检查。

采用独立上下文的 Reviewer，避免直接看到其他审稿人的意见后产生一致性偏差。

所有 Reviewer 必须输出结构化问题列表：Severity、Location、Claim、Evidence、Failure Type、Suggested Repair、Verification Requirement。

审稿通过不等于数学正确。多个模型达成共识不等于严格证明。真正的验证状态必须根据证据等级单独显示。

至少区分：

- FORMALLY_VERIFIED
- EXACTLY_COMPUTED
- AI_REVIEWED
- HUMAN_REVIEWED
- EMPIRICALLY_SUPPORTED
- PARTIAL_RESULT
- UNVERIFIED
- REFUTED
- KNOWN_RESULT
- STAGNATED

允许同一结论具有多个证据标签，并明确它们的具体含义。

## 14. Proof Repair and Failure Intelligence

禁止简单重复相同 Prompt 直到模型偶然输出正确答案。建立结构化失败分析系统。

失败类型包括 Incorrect Lemma、Invalid Inference、Hidden Assumption、Missing Case、Circular Reasoning、Algebraic Error、Quantifier Error、Semantic Mismatch、Unsupported Citation、Lean Tactic Failure、Invalid Formalization、Dependency Failure、Resource Exhaustion。

系统必须根据失败类型选择修复方法。

支持局部证明修复、子引理替换、形式化目标重建、自动重新分解、证明策略切换、反例引导修复、已验证前缀复用、分支重新搜索、依赖失效传播、无效策略终止。

建立 Failure Intelligence Engine，将失败转换为可复用的结构化研究知识，而不是简单的错误日志。必须避免错误记忆污染后续研究。

## 15. Muse and Scientific Literature Intelligence

保留并全面升级当前 Muse 集成能力。

支持已获授权的 Muse 邮件工作流、官方 API（如果用户拥有权限）、Manual Handoff、arXiv、OpenAlex、Crossref、Semantic Scholar、zbMATH Open、OEIS、其他可信公开数学文献来源。

建立真正的数学文献研究模块：

- Query Planning
- Mathematical Concept Expansion
- Citation Graph
- Related Theorem Retrieval
- Literature Deduplication
- DOI Verification
- arXiv Identifier Verification
- PDF Import
- BibTeX Import
- Mathematical Formula Extraction
- Relevant Lemma Extraction
- Citation Context Retrieval
- Literature Coverage Analysis

每一条引用必须具备可验证来源。禁止虚构论文、作者、DOI、定理编号和研究结论。如果无法验证引用，必须明确标记为未验证。

原创性审计必须区分：已知结果、已知结果的新证明、已知结果的推广、新的特殊情况、潜在新结果、无法确定原创性。

不存在保证覆盖全部数学文献的自动检索系统。禁止将没有检索到相同结果直接解释为证明了原创性。

## 16. Research Evolution Engine

实现真正的评测驱动科研策略优化系统。系统不能仅仅完成研究任务，还需要根据研究结果改善未来的科研策略。

可优化对象包括模型路由、证明搜索策略、Agent 任务分配、文献检索策略、Prompt 模板、上下文构建策略、审稿策略、修复策略、预算分配、分支优先级、数学工具选择。

采用 Contextual Bandits、Bayesian Optimization、Evolutionary Strategy Search、Prompt Optimization、Offline Policy Evaluation、Ablation-guided Optimization、Curriculum Learning。

从简单、可验证的方法开始。仅在实验支持时引入更复杂的优化算法。

系统必须具有严格的策略发布流程：

1. 从当前生产策略生成候选策略。
2. 在隔离实验环境中运行候选策略。
3. 使用开发评测集进行初筛。
4. 使用独立验证集进行评价。
5. 检查正确性、安全性、成本和性能。
6. 生成对比报告。
7. 通过发布门槛和必要人工审核。
8. 创建新策略版本。
9. 支持快速回滚。

最终测试集必须隔离，不能参与策略调参。Agent 不允许自行修改可信验证器、安全策略、核心权限和预算限制。

不得通过降低验证标准、跳过审稿或伪造通过状态提高 Benchmark 成绩。

## 17. Research Evidence Ledger

建立完整的科研证据账本。任何研究报告中的关键数学结论必须具有可追溯证据。

证据账本记录：Claim ID、Statement Version、Statement Hash、Supporting Proof、Formal Proof File、Verification Certificate、Dependencies、Toolchain Version、Model Information、Review Records、Source References、Execution Logs、Experiment Data、Budget Usage、Research Strategy Version。

支持追加式事件记录、哈希校验、版本追踪、完整性验证和导出。不需要为了营销而引入区块链。

必须确保从论文中的定理可以反向追踪到：

```text
原始研究问题 → 数学命题 → 引理 → 证明候选 → 审稿 → 验证 → 最终结论
```

如果证据或依赖失效，受影响的结论必须自动更新状态。哈希只能证明记录完整性，不能证明记录内容本身正确。

## 18. Research Benchmark Arena

建立独立、专业、可复现的数学研究评测平台。这是整个项目的核心模块，不是可选功能。

研究并合理接入适合的数学评测集，例如 miniF2F、ProofNet、Lean Workbook、PutnamBench、FIMO、FrontierMath（仅在获得合法访问权限时）、当前公开可用的数学推理及形式化证明 Benchmark。

核实各评测集的访问权限、版本、许可证和使用规则。同时创建 MathLab 自己的经过人工核验的评测集。

至少覆盖：基础数学推理、大学数学、竞赛数学、引理分解、自动形式化、Lean 证明、反例发现、错误证明检测、语义不一致检测、假设注入检测、文献真实性、证明修复、长程研究任务、研究中断恢复。

建立 Baseline：

- 单模型直接求解
- 单模型工具增强
- 固定多模型流程
- MathLab Studio 1.0
- MathLab Studio 2.0

在具备公平接入条件时加入外部先进系统作为对照。

对照实验必须控制：相同题目、相同模型版本或明确的模型差异、相近 Token Budget、相近计算时间、相近成本、相同工具权限、相同成功标准、相同测试环境。

记录：

- Problem Solve Rate
- Formal Verification Rate
- Semantic Alignment Accuracy
- False Acceptance Rate
- False Rejection Rate
- Counterexample Discovery Rate
- Proof Repair Success Rate
- Time to First Verified Result
- Cost per Verified Result
- Token Efficiency
- Research Recovery Rate
- Citation Validity
- Reproducibility Rate
- Memory Reuse Benefit
- Search Efficiency

使用适当的重复试验、统计分析、不确定性区间及消融实验。避免测试集污染和选择性报告。未完成、超时、预算耗尽和验证失败必须计入统计。

不得用不同难度的数据或无限额外计算资源制造虚假优势。如果没有超越竞争系统，必须如实报告差距并继续优化。

## 19. Research Manuscript Engine

建立专业数学论文生成系统。论文必须从已记录的研究证据生成，而不是让模型自由创造研究成果。

支持 LaTeX、PDF、Markdown、BibTeX、Lean Proof Files、Research Logs、Supplementary Materials、Experiment Data、Reproduction Scripts、Artifact Manifest。

标准结构：Abstract、Introduction、Related Work、Definitions、Preliminaries、Main Results、Proofs、Experiments、Limitations、Reproducibility、References。

所有主要数学结论必须关联证据账本。区分已证明结果、部分结果、实验观察、猜想和未解决问题。

禁止自动虚构学术作者、机构归属、教授背书、实验数据和学术贡献。AI 使用情况按投稿场所政策披露。最终对外发表之前必须经过用户审核。

## 20. Research Runtime Engineering

实现世界一流水平的工程质量。

采用 Modular Architecture、Clean Architecture、Domain-driven Design、Event-driven Runtime、Typed Interfaces、Plugin Architecture、Dependency Injection、Structured Logging、Persistent Task Scheduling、Resource-aware Concurrency。

以当前 TypeScript/React 技术栈为默认迁移基础。只有在基准测试、安全需求或工程维护性证明有明确优势时，才考虑将特定核心模块迁移到 Rust。不要为了看起来高级而重写全部语言栈。

实现：任务租约、幂等操作、Checkpoint、Event Sourcing、崩溃恢复、优先级队列、Worker Pool、Backpressure、并发隔离、重试策略、可取消任务、本地优先存储、数据迁移、备份与恢复、API Versioning、OpenTelemetry 兼容观测接口。

优先保证单机运行可靠。分布式执行作为可选扩展，不强迫用户部署 Kubernetes 或复杂服务器。

## 21. Security and Trust Architecture

所有文献、网页、模型输出、第三方 Agent 输出和工具返回结果默认视为不可信数据。

实现：

- Prompt Injection Defense
- Capability-based Permissions
- Process Sandboxing
- Filesystem Isolation
- Network Policy
- Secret Management
- Credential Redaction
- Input Validation
- Output Schema Validation
- Dependency Security Checks
- Artifact Integrity
- Audit Logging

任何第三方模型不得直接控制系统权限。数学代码执行、Lean 工具、Python、符号计算、文献解析必须具备资源限制与适当隔离。

禁止读取与任务无关的个人文件、凭证、浏览器会话、环境变量和其他项目秘密。禁止 Agent 自动上传私人研究内容或未经授权调用付费服务。

任何外部通信、发布、邮件发送、上传及高风险文件修改必须遵守用户授权。

## 22. World-Class Research Workspace UI/UX

彻底提升前端，但不要为炫酷牺牲可读性和稳定性。产品定位是专业科研工作站，而不是普通聊天软件。

参考高端 IDE、专业科研仪器控制界面、Bloomberg 风格信息密度、Mathematica Notebook、Linear 的交互设计、高质量数据可视化工具。

页面至少包括：

1. Research Command Center
2. Research Hypergraph
3. Live Agent Observatory
4. Mathematical Notebook
5. Proof Explorer
6. Formal Verification Workspace
7. Literature Intelligence
8. Mathematical Knowledge Bank
9. Benchmark Arena
10. Strategy Evolution Lab
11. Evidence Ledger
12. Manuscript Studio
13. Model & Provider Settings
14. Research History

重点打造 Research Hypergraph：实时研究分支生成、AND/OR 关系、证明路径、失败路径、已验证引理、可展开节点、数学公式渲染、时间轴回放、依赖关系高亮、自动布局、大规模图谱性能优化。

Agent Observatory：实时任务状态、模型身份、当前研究目标、预算消耗、研究行动说明、工具调用、审稿与验证结果。

不要宣称能够展示模型隐藏的真实思维过程，只展示系统获得并允许公开的研究产物、行动记录和状态。

Benchmark Arena：实际成功率、成本对比、时间对比、消融实验、模型表现、搜索策略表现、可交互数据分析。

所有 UI 数据必须来自真实后端。禁止将静态假数据伪装为真实运行。

设计风格：精致深色科研工作站、克制的蓝紫色与青绿色状态标识、高质量字体层级、数学公式清晰渲染、流畅但不干扰阅读的动画、可缩放图谱、专业数据可视化、响应式布局、完整键盘操作、高性能渲染。

保留 macOS 桌面应用。尽可能提供 Windows 和 Linux 支持，但未实际验证的平台不能宣称已经支持。

## 23. Research Modes

设计多种科研模式。

| Mode | 用途 |
|---|---|
| Quick Solve | 快速数学解题。 |
| Deep Solve | 多模型、多策略深入证明。 |
| Formal Proof | 优先进行 Lean 形式化证明。 |
| Counterexample Search | 集中搜索反例。 |
| Open Problem Research | 针对开放数学问题进行长期探索。 |
| Literature Research | 研究文献及相关数学结果。 |
| Conjecture Discovery | 探索新的猜想及推广。 |
| Paper Verification | 审查已有论文及证明。 |
| Research Reproduction | 复现已有研究成果。 |
| Autonomous Research | 在用户指定预算和授权范围内自主执行长期数学科研。 |
| Strategy Lab | 评测并优化研究策略。 |

不同模式共享底层科研内核，而不是分别实现一套重复系统。

## 24. 最重要的原创研究方向

不要仅把所有现有工具组合起来。围绕以下候选研究方向开发 MathLab 自身具有潜在研究价值的算法。

### A. Verification-Guided Hypergraph Search

利用形式化验证信号、引理依赖和共享证明子图指导数学研究搜索。研究它是否能够在相同预算下提高有效证明发现率。

### B. Negative Mathematical Knowledge

研究如何将失败证明、反例、错误假设和无效策略转化为能够安全复用的数学负知识。研究它是否能够减少重复失败，同时避免错误剪枝。

### C. Evidence-Calibrated Model Routing

利用实际形式化验证、语义一致性、失败记录和成本数据决定模型分配，而不是依赖模型自报置信度。

### D. Semantic-Constrained Proof Discovery

将语义一致性约束直接嵌入证明搜索过程，而不是仅在最终阶段检查。

### E. Budget-Constrained Research Evolution

在正确性约束、计算预算和验证要求下，优化数学科研策略。

### F. Cross-Problem Verified Lemma Reuse

研究如何安全地跨研究项目复用已验证数学引理，并正确处理不同定义、上下文和形式化依赖。

以上名称和方向均为候选研究设计。必须开展相关文献调研、正式问题定义、算法实现、对照实验及消融实验。在没有证据之前不得宣称这些方向是全球首创。

## 25. 强制实施顺序

禁止一次性删除当前所有代码并留下无法运行的项目。采用可验证的分阶段迁移策略。

### Phase 0 — Audit and Baseline

- 审计整个项目。
- 运行现有测试。
- 保存赛前或重构前基准版本。
- 记录实际可运行功能。
- 完成竞争系统调研。
- 建立新架构设计。
- 建立功能迁移矩阵。
- 保存原有实现的对照实验结果。

### Phase 1 — Independent Core

- 独立运行时。
- Provider Gateway。
- Tool Runtime。
- Event Store。
- 安全层。
- 数据模型。

### Phase 2 — Research Hypergraph

- 数学研究超图。
- 分支管理。
- 动态科研计划。
- 任务调度。
- 局部修复与回退。

### Phase 3 — Research Intelligence

- 多策略证明搜索。
- 反例搜索。
- 自适应模型路由。
- 数学知识库。
- 上下文引擎。

### Phase 4 — Mathematical Trust

- Lean 和 Mathlib。
- 语义验证防火墙。
- 对抗审稿。
- 证据账本。
- 可复现研究包。

### Phase 5 — Benchmark and Evolution

- Benchmark Arena。
- Baseline。
- 对照实验。
- 消融实验。
- 策略演化。

### Phase 6 — Product Excellence

- 新版科研工作站。
- 桌面软件打包。
- 文档。
- Demo。
- 实际用户流程测试。

### Phase 7 — Final Scientific and Engineering Audit

- 性能测试。
- 安全测试。
- 数学正确性测试。
- 独立性与许可证审计。
- 完整功能测试。
- 竞争系统对比。
- 实验可复现性检查。

每个 Phase 必须有可运行交付成果。完成一个模块之后必须实际测试，不允许只创建空接口、空页面、TODO 或 Mock，然后宣称已经完成。

## 26. 不允许出现的问题

绝对禁止：

- Fake AI Agent
- Fake Benchmark
- Fake Math Result
- Fake Lean Verification
- Fake Research Paper
- Fake Citation
- Fake Provider Integration
- Fake Progress
- Hardcoded Success
- Hidden Mock Data
- Unauthorized API Usage
- Fabricated Performance Claims
- Fabricated Originality Claims
- Unverified Academic Claims

不得用大量复杂功能掩盖核心科研能力不足。不得为了完成演示跳过数学验证。不得把一个形式化证明成功误报为所有自然语言研究主张均正确。

不得在未进行实际实验的情况下宣称超越 AlphaProof、Aristotle、Aletheia 或其他系统。

## 27. 最终验收标准

新版 MathLab Studio 至少应当证明以下能力：

1. 独立于 Cezar 核心运行时执行科研任务。
2. 支持真实、已获授权的多供应商模型。
3. 能处理多个并行数学研究分支。
4. 能动态分解数学命题。
5. 能搜索证明与反例。
6. 能复用已验证数学知识。
7. 能识别并修复错误证明。
8. 能进行真实 Lean/Mathlib 验证。
9. 能检测数学命题语义变化。
10. 能在预算限制下有效调度。
11. 能恢复中断和崩溃后的研究任务。
12. 能保存完整研究证据。
13. 能输出可复现研究包。
14. 能运行真实数学 Benchmark。
15. 能与 MathLab 1.0 进行公平对照。
16. 能测量策略优化带来的实际收益。
17. 能提供专业、稳定的桌面科研体验。
18. 能通过许可证、来源和安全审计。
19. 能明确区分已验证结论与未验证研究进展。
20. 能在实验支持的维度上展示相对于现有系统的竞争优势。

若任何要求未完成，必须明确标记为 PARTIAL、BLOCKED 或 TODO，并记录原因。

## 28. FRONTIER//26 Hackathon 兼容性

当前 MathLab Studio 是赛前已有项目。

为比赛建立清晰的贡献记录：

- 保留赛前 Git commit SHA。
- 保留已有功能清单。
- 将比赛期间开发的新功能单独记录。
- 创建独立开发分支。
- 记录真实开发时间。
- 生成 FRONTIER_CONTRIBUTIONS.md。
- 生成比赛 Demo 文档。
- 生成真实评测报告。
- 保留第三方许可证和归属声明。

严格遵守比赛正式开发时间。不得把比赛开始前完成的开发伪装成比赛期间贡献。不要因为比赛期限而降低验证标准。

比赛版本优先完整实现科研超图、自适应研究搜索、语义验证和 Benchmark 等能够组成闭环的核心能力。长期完整版按照全部架构要求持续推进。

## 29. Autonomous Development Protocol

现在开始执行。

不要仅仅向我输出架构建议、开发计划或示例代码。

你需要实际阅读仓库、设计模块、修改代码、迁移功能、运行测试、验证数学工具、检查 UI 并不断解决发现的问题。

先完成只读审计和架构规划，再进行实际重构。在任何破坏性重构之前保存可恢复基线。

维护以下持续更新的文件：

- MASTER_PLAN.md
- ARCHITECTURE_V2.md
- IMPLEMENTATION_STATUS.md
- MIGRATION_PLAN.md
- COMPETITIVE_RESEARCH.md
- ORIGINAL_CONTRIBUTIONS.md
- RESEARCH_ALGORITHMS.md
- BENCHMARK_REPORT.md
- SECURITY_AUDIT.md
- PROVENANCE.md
- DECISION_LOG.md
- TEST_REPORT.md

所有实现都必须具备真实测试。所有科学结论都必须具备相应证据。

遇到问题时优先自行调查、修复、重新测试，而不是轻易停止。

遇到缺失账户、未经授权的服务、付费行为、安全限制或需要人工数学判断的问题时，明确记录阻塞，不得伪造完成结果。

优先自主完成所有不需要额外授权的工程工作。禁止未经明确授权强制推送、删除远程历史、发布正式版本或公开私人研究数据。

每一个阶段必须保持项目可运行。不要牺牲已有可靠功能。不要为了架构复杂度而增加复杂度。不要把功能数量当成先进程度。

最终目标是打造一个真正具有独立架构、可信数学研究能力、可扩展科研运行时、自适应探索算法、严谨验证系统、持续策略优化能力、专业用户体验和公开可复现研究成果的 MathLab Studio 2.0。

**Build a mathematical research system that earns its superiority through evidence, not marketing.**

Begin with the complete repository audit and baseline verification. Then proceed with the independent architectural redesign and implementation, one verified milestone at a time.

