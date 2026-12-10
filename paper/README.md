# Paper: rating and recommendation math

`coach_ratings_ieee.tex` is a self-contained IEEE conference paper (IEEEtran
class). Figures are drawn with TikZ/pgfplots inside the file, so there are no
image files to upload.

## Build the PDF

**Overleaf (no install):** New Project -> Upload Project -> select the `.tex`
file. The compiler should be pdfLaTeX (the default). IEEEtran, pgfplots and
algorithmicx are all preinstalled on Overleaf.

**Locally:** `coach_ratings_ieee.pdf` was built with Tectonic 0.17.0, which
reruns automatically until references resolve:

```powershell
tectonic -X compile coach_ratings_ieee.tex
```

With MiKTeX or TeX Live instead, run `pdflatex coach_ratings_ieee.tex` twice.

## Contents

1. Background: Bradley-Terry, Elo, Glicko, IRT, knowledge tracing, bandits
2. System and data sources
3. Problem model: difficulty anchors and interview importance
4. Subtopic taxonomy, gating and the learn-next queue
5. Skill model: volume, difficulty ladder, quality, climb, rust (every formula
   and constant in `skill_model.py`)
6. Recommendation (every formula in `recommender.py`), revision and retry policies
7. Lessons from Glickman's "A Comprehensive Guide to Chess Ratings"
8. The Glicko alternative: implemented, evaluated, and why it was not adopted
9. Can reinforcement learning help? (deferred)
10. Evaluation plan, limitations

The acceptance-rate pivot of 70% in the difficulty formula is backed by data:
on 2,656 contest-rated problems it cut the mean error from -114 to +46 points.
