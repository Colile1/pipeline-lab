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
`pathology_cp_data`. They are recorded after the diagnosis, so they would not be
known when a prediction is needed. The lesion codes also give away part of
the answer: 65 of the 67 horses with a zero site code had no surgical lesion.
