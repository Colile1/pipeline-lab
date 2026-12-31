# Example datasets

Three small public datasets a visitor can try without uploading anything.
All were fetched from OpenML and originate from the UCI Machine Learning
Repository.

| File | OpenML id | Predicts | Changes made here |
|---|---|---|---|
| `heart-disease.csv` | 49 | `narrowed_artery` | Target renamed from `num`; `<50` written as no and the other value as yes |
| `horse-colic.csv` | 25 | `surgical_lesion` | Column names lower-cased, target written as yes and no, and five columns removed |
| `concrete-strength.csv` | 44959 | `strength` | None |

The five columns removed from the horse data are `outcome`,
`site_of_lesion`, `type_of_lesion`, `subtype_of_lesion` and
`pathology_cp_data`. They are recorded after the diagnosis, and the lesion
codes are zero exactly when there is no lesion, so leaving them in would
hand the model the answer.
