# Changing pilot

This is for an agent that changes pilot itself: an agent, a skill, a rule, a hook or the deck.

**Give the models as much freedom as possible.** Make sure the right general directives are in place and
that enough paths exist to follow them. Then stop: not so many options that the system is no longer
predictable, controllable and lean. Before you add a step, an option or a fixed order, ask whether a
directive would do, and whether something can go instead.

Where this comes from:

- Test-driven development and slices used to be central and fixed in advance. In the user's experience they
  took control away from the co-pilot, made building slow and less creative, and hurt the architecture: parts
  built alone did not fit together, and the finished product was worse for it.
- One recorded test backs the waste: six agents wrote 2.3 times as much as one for the same screen (ADR 0304).
  It found no difference in quality either way, so the part about quality is the user's experience, not a
  measured result.
