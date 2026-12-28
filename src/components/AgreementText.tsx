import {
  AGREEMENT_EFFECTIVE,
  AGREEMENT_VERSION,
  agreementSections,
} from '@/data/agreement';

/**
 * 协议正文。首次启动的协议门和设置页里的「查看协议」共用这一份，
 * 保证两处内容永远一致。就是普通协议排版，不做额外强调。
 */
export function AgreementText() {
  return (
    <div className="space-y-4 text-[13px] leading-6">
      {agreementSections.map((s) => (
        <section key={s.heading}>
          <h4 className="flex items-baseline gap-2 text-[13px] font-semibold text-ink">
            {s.heading}
            <span className="ak-label shrink-0">{s.en}</span>
          </h4>
          <div className="mt-1.5 space-y-1.5">
            {s.body.map((p, i) => (
              <p key={i} className="text-[12px] leading-[1.75] text-muted">
                {p}
              </p>
            ))}
          </div>
        </section>
      ))}

      <p className="ak-label border-t border-line pt-3">
        VERSION {AGREEMENT_VERSION} · EFFECTIVE {AGREEMENT_EFFECTIVE}
      </p>
    </div>
  );
}
