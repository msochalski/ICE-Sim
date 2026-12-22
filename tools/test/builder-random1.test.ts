// The engine builder: random engines never break the calculation.
import test from "node:test"; import { randomEngines } from "../builder-lib.ts";
test("ten random engines run, seeds from 1", () => randomEngines(1, 10));
