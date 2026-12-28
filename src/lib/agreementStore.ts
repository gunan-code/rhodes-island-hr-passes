import { AGREEMENT_VERSION } from '@/data/agreement';

const KEY = 'ark-agreement';

export interface AgreementRecord {
  version: string;
  at: string;
}

/** 独立于 zustand 存储：协议是否同意不该被「重置为内置目录」清掉 */
export function readAgreement(): AgreementRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AgreementRecord;
    return typeof parsed?.version === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

/** 协议版本号变了会重新弹一次，符合第九条的约定 */
export const isAgreementAccepted = (): boolean =>
  readAgreement()?.version === AGREEMENT_VERSION;

export function acceptAgreement(): AgreementRecord {
  const record: AgreementRecord = {
    version: AGREEMENT_VERSION,
    at: new Date().toISOString(),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // 写入失败（隐私模式 / 存储写满）时只影响下次启动是否再弹，不影响本次使用
  }
  return record;
}
