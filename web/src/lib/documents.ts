import type { DocumentKind } from '../types'

/** Government IDs (passport, Aadhaar, PAN, voter ID, licence): their numbers are never kept in full. */
const identityKinds: DocumentKind[] = ['passport', 'aadhaar', 'pan', 'driving-licence', 'voter-id', 'ration-card', 'id-card']
export const isIdentityDocument = (kind: DocumentKind) => identityKinds.includes(kind)

/**
 * What is kept of a document's number: for a passport or ID card only its last 4 letters or digits, so a leak can
 * never expose the full number; anything else (policy, warranty, serial numbers) as typed. The server does the same.
 */
export function safeDocumentNumber(kind: DocumentKind, number: string): string | undefined {
  const n = number.trim()
  if (!n) return undefined
  if (!isIdentityDocument(kind)) return n.slice(0, 200)
  const chars = n.replace(/[^\p{L}\p{N}]/gu, '')
  return chars ? chars.slice(-4) : undefined
}

/** "No. HLT/2025/88231", or for an ID "ends in 4567". */
export const documentNumberText = (kind: DocumentKind, number: string) => (isIdentityDocument(kind) ? `ends in ${number}` : `No. ${number}`)
