# thread-transfer design notes

- Most of the feature already exists: an owner may pass (`mayWrite`), a pass moves `item.owner` and carries in-flight replies, the fallback reads the stored owner. The block is `PASS_KINDS` alone.
- `fellBackNote` needs no code change: it reads `PASS_KINDS`, so widening it flips the "cannot be passed back" text for architect and auditor (spec 7).
- The carried reply's clock (spec 6) was found by walking `ownersTimeUp` against the unheard rule in `fallbackFor`.
- Four pinning tests assert `PASS_KINDS` is pilot and qa; S1 owns them so no slice half-builds the widening.
- Merge step: itm_d620e0bfc595, merged none. Depth: forks (itm_684454906d8c).
