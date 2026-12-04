export const HH_CANDIDATE_HANDOFF = 'hr-hh-candidate';

export type HhCandidateContact = {id: string; name: string; phone: string};

export function readHhCandidateContact(): HhCandidateContact | null {
  try {
    const raw = window.sessionStorage.getItem(HH_CANDIDATE_HANDOFF);
    if (!raw) return null;
    const {id, name, phone} = JSON.parse(raw) as Partial<HhCandidateContact>;
    if (typeof id !== 'string' || !id || id.length > 120 || typeof name !== 'string' || typeof phone !== 'string') return null;
    const fullName = name.trim();
    const number = phone.trim();
    if (!fullName || fullName.length > 200 || /[\u0000-\u001f\u007f]/.test(fullName) || number.length > 30 || !/^[+\d ()-]+$/.test(number) || !/^\d{10,15}$/.test(number.replace(/\D/g, ''))) return null;
    return {id, name: fullName, phone: number};
  } catch {
    return null;
  }
}

export function clearHhCandidateContact(id: string): void {
  try {
    if (readHhCandidateContact()?.id === id) window.sessionStorage.removeItem(HH_CANDIDATE_HANDOFF);
  } catch {
    // The browser may restrict storage access.
  }
}
