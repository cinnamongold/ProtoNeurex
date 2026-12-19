# Neuromodulator Research Sources

This list supports the optional chemistry layer in `src/chemistry.js`. Each entry is a real,
citable publication used only for the qualitative mechanism. The layer is a small bounded proxy;
it is not a biological simulation, a clinical tool, or a claim about any person's brain chemistry.

## Sources

1. **Schultz, W., Dayan, P., & Montague, P. R. (1997).** "A neural substrate of prediction and
   reward." *Science*, 275(5306), 1593–1599. https://doi.org/10.1126/science.275.5306.1593
   - Plain summary: midbrain dopamine neurons fire above baseline when an outcome is better than
     predicted and below baseline when it is worse. This is the reward prediction error (RPE) signal
     used by temporal-difference learning. Learning is driven by the difference between received
     and expected reward, not by reward alone.

2. **Doya, K. (2002).** "Metalearning and neuromodulation." *Neural Networks*, 15(4–6), 495–506.
   https://doi.org/10.1016/S0893-6080(02)00044-8
   - Plain summary: proposes that neuromodulators set global learning parameters: dopamine carries
     reward prediction error, serotonin sets the time scale of reward prediction, noradrenaline
     controls randomness/exploration, and acetylcholine controls the speed of memory update
     (learning rate). This is the main source for treating modulators as meta-learning signals.

3. **Yu, A. J., & Dayan, P. (2005).** "Uncertainty, neuromodulation, and attention." *Neuron*,
   46(4), 681–692. https://doi.org/10.1016/j.neuron.2005.04.026
   - Plain summary: distinguishes expected uncertainty, tracked by acetylcholine and used to
     allocate attention to cues, from unexpected uncertainty, signalled by noradrenaline and used
     to reset beliefs and increase learning when predictions are violated. The two signals interact
     and can act partly antagonistically and partly synergistically.

4. **Aston-Jones, G., & Cohen, J. D. (2005).** "An integrative theory of locus coeruleus-
   norepinephrine function: adaptive gain and optimal performance." *Annual Review of
   Neuroscience*, 28, 403–450. https://doi.org/10.1146/annurev.neuro.28.061604.135709
   - Plain summary: locus coeruleus noradrenaline activity has tonic and phasic modes that adjust
     the gain of information processing, balancing focused exploitation against exploratory
     behaviour; high tonic activity is associated with distractibility and exploration, phasic
     bursts with focused responding.

5. **Daw, N. D., Kakade, S., & Dayan, P. (2002).** "Opponent interactions between serotonin and
   dopamine." *Neural Networks*, 15(4–6), 603–616.
   https://doi.org/10.1016/S0893-6080(02)00052-7
   - Plain summary: models dopamine and serotonin as opponents in prediction and choice: average
     (tonic) dopamine promotes responding and long-run reward rate, while serotonin opposes
     motor/choice output and supports behavioural inhibition; phasic signals also encode
     punishment prediction and reward omission.

6. **Cools, R., Nakamura, K., & Daw, N. D. (2011).** "Serotonin and dopamine: unifying affective,
   activational, and decision functions." *Neuropsychopharmacology*, 36(1), 98–113.
   https://doi.org/10.1038/npp.2010.121
   - Plain summary: reviews evidence that dopamine and serotonin jointly shape vigour, behavioural
     inhibition, time discounting and value-based choice rather than one being simply "good" and
     the other "bad"; serotonin is linked to patience and to withholding actions.

7. **Miyazaki, K., Miyazaki, K. W., & Doya, K. (2012).** "The role of serotonin in the regulation
   of patience and impulsivity." *Molecular Neurobiology*, 45(2), 213–224.
   https://doi.org/10.1007/s12035-012-8232-6
   - Plain summary: reviews evidence that serotonin promotes waiting for delayed rewards and
     suppresses impulsive choice; low serotonin is associated with steep discounting and
     impulsive action.

8. **Boureau, Y.-L., & Dayan, P. (2011).** "Opponency revisited: competition and cooperation
   between dopamine and serotonin." *Neuropsychopharmacology*, 36(1), 74–97.
   https://doi.org/10.1038/npp.2010.151
   - Plain summary: refines the opponent view: dopamine and serotonin interact in a context-
     dependent way, with competition in some motivational processes (invigoration versus
     inhibition) and cooperation in others, so their roles are better modelled as gated
     modulation than a single opposing axis.

9. **Hasselmo, M. E., & Sarter, M. (2011).** "Modes and models of forebrain cholinergic
   neuromodulation of cognition." *Neuropsychopharmacology*, 36(1), 52–73.
   https://doi.org/10.1038/npp.2010.104
   - Plain summary: acetylcholine signals cues and attention, enhances encoding of new
     associations and memory formation, and modulates cue detection; cholinergic activity helps
     the system decide when to learn and what to attend to.

10. **Niv, Y., Daw, N. D., Joel, D., & Dayan, P. (2007).** "Tonic dopamine: opportunity costs and
    the control of response vigor." *Psychopharmacology*, 191(3), 507–520.
    https://doi.org/10.1007/s00213-006-0502-4
    - Plain summary: tonic dopamine is modelled as setting the average reward rate and opportunity
      cost of delay, which controls how vigorously responses are performed. Higher tonic
      dopamine makes active responding cheaper relative to waiting.

11. **Grace, A. A. (1991).** "Phasic versus tonic dopamine release and the modulation of dopamine
    system responsivity: a hypothesis for the etiology of schizophrenia." *Neuroscience*, 41(1),
    1–24. https://doi.org/10.1016/0306-4522(91)90196-U
    - Plain summary: distinguishes tonic baseline dopamine release from phasic bursts and argues
      that autoreceptor-mediated feedback keeps phasic responses proportional to tonic activity.
      This motivates homeostatic adaptation and bounded phasic signals.

12. **Bouret, S., & Sara, S. J. (2005).** "Network reset: a simplified overarching theory of locus
    coeruleus noradrenaline function." *Trends in Neurosciences*, 28(11), 574–582.
    https://doi.org/10.1016/j.tins.2005.09.002
    - Plain summary: proposes that noradrenaline bursts act as a network reset when an unexpected
      event invalidates current predictions, so previously learned responses are interrupted and
      new associations can form.

13. **Sara, S. J. (2009).** "The locus coeruleus and noradrenergic modulation of cognition."
    *Nature Reviews Neuroscience*, 10(3), 211–223. https://doi.org/10.1038/nrn2573
    - Plain summary: reviews how noradrenaline arousal modulates attention and memory; phasic
      bursts around salient or unexpected events help encode and reorganise memories, while
      tonic arousal levels change overall cognitive mode.

14. **Turrigiano, G. G., & Nelson, S. B. (2004).** "Homeostatic plasticity in the developing
    nervous system: what is it, how can we recognize it, and why does it matter?" *Nature Reviews
    Neuroscience*, 5(2), 97–107. https://doi.org/10.1038/nrn1327
    - Plain summary: reviews homeostatic plasticity: neural systems scale and return toward a
      stable set point after perturbations, preventing runaway activity while preserving learning.
      This motivates fixed relaxation toward baselines and hard bounds.

## How the sources map to the design

| Mechanism | Sources | Used for |
| --- | --- | --- |
| Phasic dopamine RPE | 1, 2, 11 | Outcome − expected reward on real confirmations/corrections; drives learning rate, temperature and neural feedback reward |
| Tonic dopamine | 5, 6, 10, 11 | Slow value/vigour level; raises temperature modestly and contributes to neural feedback reward |
| Serotonin patience/value | 2, 5, 6, 7, 8 | Rises with confirmations, falls on corrections; discounts low-support candidates and lowers temperature |
| Acetylcholine attention/encoding | 2, 3, 9 | Rises on novel input and after mistakes; raises learning rate and weights input coverage |
| Norepinephrine reset/arousal | 2, 3, 4, 12, 13 | Bursts when absolute RPE crosses a threshold; resets expected reward to neutral baseline and raises exploration |
| Homeostasis | 11, 14 | Exponential relaxation to baselines, hard min/max clamps, bounded event log |

All numeric constants (baselines, gains, decay rates, reset threshold, factor limits) are design
choices picked to keep factors modest and the state stable. They are not measurements from the
papers. `docs/CHEMISTRY.md` marks each choice as such.
