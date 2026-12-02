import { Plus } from 'lucide-react';
import { Button } from '../ui';
import {STAGES } from '../progress';
import { go } from '../App';

const DETAIL: Record<string, string> = {
  understand: 'Claude restates definitions, quantifiers and hypotheses, and lists ambiguities without changing the problem.',
  literature: 'Databases are searched automatically and your Muse is emailed; references without identifiers stay unverified.',
  prove: 'Gemini and GPT work blind to each other; computations run in a sandbox and count only as evidence.',
  review: 'Claude referees the proof; issues go back for targeted repair, possibly several rounds.',
  lean: 'The proof is written in Lean 4 and kernel-checked; sorry, axioms and swapped statements are rejected.',
  paper: 'A frozen LaTeX paper is reviewed independently by three fresh sessions; all three must pass.',
  novelty: 'Main claims are compared with the literature; known results are reframed honestly.',
  approve: 'You approve, then a full package is exported. MathLab never submits anything.',
};

export function Guide() {
  return (
    <div className="h-full overflow-y-auto">
      <article className="mx-auto max-w-[760px] px-8 py-10">
        <h1 className="display text-[30px] font-semibold leading-tight text-ink">{'How MathLab works'}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{'Write the statement, press Start, and come back when it needs you. Every study follows the same 8-step route.'}</p>

        <ol className="relative mt-8">
          {STAGES.map((s, i) => (
            <li key={s.key} className="relative flex gap-4 pb-7 last:pb-0">
              {i < STAGES.length - 1 && <span className="absolute left-[17px] top-[38px] h-[calc(100%-38px)] w-[2px] bg-line" aria-hidden />}
              <span className="display z-10 grid size-[36px] shrink-0 place-items-center rounded-full border border-line-strong bg-panel text-[15px] font-semibold text-ink">{i + 1}</span>
              <div className="pt-1">
                <h2 className="text-[15px] font-semibold text-ink">{s.en}</h2>
                <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{DETAIL[s.key]}</p>
              </div>
            </li>
          ))}
        </ol>

        <h2 className="display mt-12 text-[20px] font-semibold text-ink">{'When it turns amber'}</h2>
        <dl className="mt-4 divide-y divide-line rounded-[14px] border border-line bg-panel">
          {[
            ['Usage limit reached', 'It names the model and reset time. Press Resume afterwards; nothing is substituted.'],
            ['Waiting for Muse', 'The request was emailed; it resumes automatically when Muse replies.'],
            ['Confirm the Lean statement', 'Check the Lean statement on the Verification tab, then confirm.'],
            ['Approve the export', 'All gates passed; approve to export.'],
          ].map(([k, v]) => (
            <div key={k} className="grid gap-1 px-5 py-4 md:grid-cols-[180px_1fr]"><dt className="text-[13.5px] font-semibold text-ink">{k}</dt><dd className="text-[13.5px] leading-relaxed text-ink-2">{v}</dd></div>
          ))}
        </dl>

        <h2 className="display mt-12 text-[20px] font-semibold text-ink">{'Quitting and resuming'}</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">{'Quitting pauses running studies at the current step; Resume continues without redoing finished steps.'}</p>

        <Button variant="primary" className="mt-10 h-[36px] px-4 text-[13.5px]" onClick={() => go('new')}><Plus size={15} /> {'Start a study'}</Button>
      </article>
    </div>
  );
}
