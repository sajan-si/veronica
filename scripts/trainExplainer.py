"""Fit the main-contributor selector to synthetic examples labelled by point rank."""
from pathlib import Path
import numpy as np
from sklearn.linear_model import LogisticRegression

names = ["energy", "sugars", "saturatedFat", "salt", "sweeteners"]
rng = np.random.default_rng(42)
rows = rng.integers(0, [11, 16, 11, 21, 5], size=(40000, 5))
# Balance the classes, including sweeteners which rarely lead by chance.
for i in range(5):
    extra = rng.integers(0, 4, size=(2000, 5))
    extra[:, i] = 4
    rows = np.vstack([rows, extra])
unique = (rows == rows.max(axis=1)[:, None]).sum(axis=1) == 1
rows = rows[unique]
model = LogisticRegression(C=10, max_iter=2000).fit(rows, rows.argmax(axis=1))
import json
data = {"features": names, "weights": model.coef_.round(6).tolist(),
        "bias": model.intercept_.round(6).tolist()}
path = Path(__file__).resolve().parents[1] / "lib/explainerModel.mjs"
path.write_text("export default " + json.dumps(data, separators=(",", ":")) + ";\n")
print(len(rows), "training rows")
