import { describe, expect, it } from 'vitest'
import { AppError } from '@/contracts'
import { errorMessage } from './messages'

describe('errorMessage', () => {
  it('names the cause of a failed connection', () => {
    expect(errorMessage(new AppError('bad_credentials'))).toBe('Identifiant ou mot de passe incorrect.')
    expect(errorMessage(new AppError('expired'))).toBe('Votre abonnement a expiré. Contactez votre fournisseur.')
    expect(errorMessage(new AppError('not_iptv'))).toBe('Cette adresse ne correspond pas à un serveur IPTV.')
    expect(errorMessage(new AppError('timeout'))).toBe(errorMessage(new AppError('unreachable')))
  })

  it('never shows technical details', () => {
    expect(errorMessage(new AppError('http', 'HTTP 502 from upstream', 502))).not.toMatch(/502|upstream/)
    for (const error of [new Error('ECONNREFUSED 10.0.0.1'), 'toString', undefined, null, {}]) {
      expect(errorMessage(error)).toBe("Quelque chose n'a pas fonctionné. Réessayez.")
    }
  })

  it('does not ask for a reload, which the page does without', () => {
    expect(errorMessage('server_stopped')).toBe('ZkPlayer est arrêté. Relancez-le depuis son icône, puis réessayez.')
  })

  it('accepts a bare code', () => {
    expect(errorMessage('empty_playlist')).toBe('Cette playlist est vide ou illisible.')
  })
})
