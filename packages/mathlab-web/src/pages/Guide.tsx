import { Plus } from 'lucide-react';
import { Button } from '../ui';
import { L, STAGES } from '../progress';
import { go } from '../App';

const DETAIL: Record<string, [string, string]> = {
  understand: ['Claude 先复述题目：哪些是定义、量词怎么排、有哪些前提。题目有歧义时会列出来，但不会擅自改题。', 'Claude restates definitions, quantifiers and hypotheses, and lists ambiguities without changing the problem.'],
  literature: ['自动检索 arXiv、OpenAlex、zbMATH、Semantic Scholar，再给你的 Muse 发邮件要文献报告。没有 DOI 的文献会标成「未核实」。', 'Databases are searched automatically and your Muse is emailed; references without identifiers stay unverified.'],
  prove: ['一个求证模型尝试多种证明方法，并先找反例。数值计算只在沙箱里跑，只算证据不算证明。', 'One prover tries several approaches after looking for counterexamples; computations run in a sandbox and count only as evidence.'],
  review: ['Claude 扮演严格的期刊审稿人专门挑错。发现问题就把具体位置和原因交回去针对性修复，可能来回好几轮。', 'Claude referees the proof; issues go back for targeted repair, possibly several rounds.'],
  lean: ['把证明写成 Lean 4，由 Lean 内核机器检查。禁止 sorry、自定义公理、偷换命题；严格模式下必须通过。', 'The proof is written in Lean 4 and kernel-checked; sorry, axioms and swapped statements are rejected.'],
  paper: ['写成 LaTeX 论文并冻结（算哈希），GPT、Gemini、Claude 三个全新会话分别独立终审，必须三票都通过，不投票。', 'A frozen LaTeX paper is reviewed independently by three fresh sessions; all three must pass.'],
  novelty: ['把主要结论和已有文献比对，分成「已知」「可由已知推出」「可能新」「无法判断」。已知结果会改写成复现或教学性成果。', 'Main claims are compared with the literature; known results are reframed honestly.'],
  approve: ['看一下审稿和验证结果，满意就批准，导出包含论文、Lean 证明、审稿记录的完整成果包。MathLab 不会替你投稿。', 'You approve, then a full package is exported. MathLab never submits anything.'],
};

export function Guide() {
  return (
    <div className="h-full overflow-y-auto">
      <article className="mx-auto max-w-[760px] px-8 py-10">
        <h1 className="display text-[30px] font-semibold leading-tight text-ink">{L('怎么用 MathLab', 'How MathLab works')}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{L('你只需要写清楚命题、按开始，然后在它需要你的时候回来。每项研究都沿着同一条 8 步路线走，路线图会告诉你现在在哪一步、卡在哪里。', 'Write the statement, press Start, and come back when it needs you. Every study follows the same 8-step route.')}</p>

        <ol className="relative mt-8">
          {STAGES.map((s, i) => (
            <li key={s.key} className="relative flex gap-4 pb-7 last:pb-0">
              {i < STAGES.length - 1 && <span className="absolute left-[17px] top-[38px] h-[calc(100%-38px)] w-[2px] bg-line" aria-hidden />}
              <span className="display z-10 grid size-[36px] shrink-0 place-items-center rounded-full border border-line-strong bg-panel text-[15px] font-semibold text-ink">{i + 1}</span>
              <div className="pt-1">
                <h2 className="text-[15px] font-semibold text-ink">{L(s.zh, s.en)}</h2>
                <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{L(DETAIL[s.key]![0], DETAIL[s.key]![1])}</p>
              </div>
            </li>
          ))}
        </ol>

        <h2 className="display mt-12 text-[20px] font-semibold text-ink">{L('变黄了怎么办', 'When it turns amber')}</h2>
        <dl className="mt-4 divide-y divide-line rounded-[14px] border border-line bg-panel">
          {[
            [L('订阅额度用完', 'Usage limit reached'), L('会写明哪个模型、大约几点恢复。到点后在研究页点「继续」。不会自动换模型或花钱用 API。', 'It names the model and reset time. Press Resume afterwards; nothing is substituted.')],
            [L('等 Muse 回信', 'Waiting for Muse'), L('请求已经发到你的 Muse 邮箱，回信到了会自动继续；也可以点「立即检查收件箱」。', 'The request was emailed; it resumes automatically when Muse replies.')],
            [L('确认 Lean 命题', 'Confirm the Lean statement'), L('独立检查认为 Lean 写法可能和原题不完全一样，请在「验证」页看一眼再确认。', 'Check the Lean statement on the Verification tab, then confirm.')],
            [L('批准导出', 'Approve the export'), L('所有关卡都过了，看完结果后点「批准导出」。', 'All gates passed; approve to export.')],
          ].map(([k, v]) => (
            <div key={k} className="grid gap-1 px-5 py-4 md:grid-cols-[180px_1fr]"><dt className="text-[13.5px] font-semibold text-ink">{k}</dt><dd className="text-[13.5px] leading-relaxed text-ink-2">{v}</dd></div>
          ))}
        </dl>

        <h2 className="display mt-12 text-[20px] font-semibold text-ink">{L('退出和继续', 'Quitting and resuming')}</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">{L('在程序坞里退出 MathLab Studio（或按 ⌘Q）时，正在进行的研究会停在当前一步；下次打开点「继续」即可，已经完成的步骤不会重跑。', 'Quitting pauses running studies at the current step; Resume continues without redoing finished steps.')}</p>

        <Button variant="primary" className="mt-10 h-[36px] px-4 text-[13.5px]" onClick={() => go('new')}><Plus size={15} /> {L('开始第一项研究', 'Start a study')}</Button>
      </article>
    </div>
  );
}
