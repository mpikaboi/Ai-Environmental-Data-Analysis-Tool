"""Geology and hydrogeology formula library with a safe evaluator.

All inputs are SI unless the unit says otherwise. Formulas are stored as plain
expressions and evaluated with simpleeval, never with Python's eval().
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from typing import Any

from simpleeval import SimpleEval

MAX_EXPRESSION_LENGTH = 300
_FUNCTIONS = {
    "sqrt": math.sqrt,
    "log": math.log,       # natural log
    "log10": math.log10,
    "exp": math.exp,
    "abs": abs,
    "min": min,
    "max": max,
}
_CONSTANTS = {"pi": math.pi}


@dataclass(frozen=True)
class Input:
    name: str
    label: str
    unit: str
    default: float | None = None


@dataclass(frozen=True)
class Formula:
    id: str
    name: str
    category: str
    expression: str
    output_name: str
    output_unit: str
    inputs: tuple[Input, ...]
    description: str
    reference: str


def _in(name: str, label: str, unit: str, default: float | None = None) -> Input:
    return Input(name, label, unit, default)


FORMULAS: dict[str, Formula] = {
    f.id: f
    for f in (
        Formula(
            id="continuity", name="Continuity (Q = A × V)", category="Flow",
            expression="A * V", output_name="Discharge Q", output_unit="m³/s",
            inputs=(_in("A", "Cross-sectional area", "m²"),
                    _in("V", "Mean velocity", "m/s")),
            description="Discharge equals area times mean velocity.",
            reference="Continuity equation",
        ),
        Formula(
            id="circle_area", name="Circular pipe area", category="Flow",
            expression="pi * D**2 / 4", output_name="Area A", output_unit="m²",
            inputs=(_in("D", "Internal diameter", "m"),),
            description="Flow area of a full circular pipe.",
            reference="A = πD²/4",
        ),
        Formula(
            id="darcy_weisbach", name="Head loss, Darcy-Weisbach", category="Pipe flow",
            expression="f * (L / D) * V**2 / (2 * g)", output_name="Head loss hf",
            output_unit="m",
            inputs=(_in("f", "Darcy friction factor", "-"),
                    _in("L", "Pipe length", "m"),
                    _in("D", "Internal diameter", "m"),
                    _in("V", "Mean velocity", "m/s"),
                    _in("g", "Gravity", "m/s²", 9.81)),
            description="Friction head loss in a full pipe. Get f from the Moody diagram or Colebrook equation.",
            reference="hf = f (L/D) V² / 2g",
        ),
        Formula(
            id="hazen_williams", name="Head loss, Hazen-Williams (SI)", category="Pipe flow",
            expression="10.67 * L * Q**1.852 / (C**1.852 * D**4.87)",
            output_name="Head loss hf", output_unit="m",
            inputs=(_in("L", "Pipe length", "m"),
                    _in("Q", "Discharge", "m³/s"),
                    _in("C", "Hazen-Williams C", "-"),
                    _in("D", "Internal diameter", "m")),
            description="Empirical water-pipe head loss. Typical C is 130 to 150 for new steel or PVC.",
            reference="Hazen-Williams, SI form",
        ),
        Formula(
            id="manning_velocity", name="Manning velocity", category="Open channel",
            expression="(1 / n) * (A / P)**(2/3) * S**0.5", output_name="Mean velocity V",
            output_unit="m/s",
            inputs=(_in("n", "Manning roughness n", "-"),
                    _in("A", "Flow area", "m²"),
                    _in("P", "Wetted perimeter", "m"),
                    _in("S", "Channel slope", "m/m")),
            description="Open-channel velocity for uniform flow.",
            reference="Manning equation, SI",
        ),
        Formula(
            id="manning_discharge", name="Manning discharge", category="Open channel",
            expression="(1 / n) * A * (A / P)**(2/3) * S**0.5", output_name="Discharge Q",
            output_unit="m³/s",
            inputs=(_in("n", "Manning roughness n", "-"),
                    _in("A", "Flow area", "m²"),
                    _in("P", "Wetted perimeter", "m"),
                    _in("S", "Channel slope", "m/m")),
            description="Open-channel discharge for uniform flow.",
            reference="Manning equation, SI",
        ),
        Formula(
            id="hydraulic_gradient", name="Hydraulic gradient", category="Groundwater",
            expression="dh / L", output_name="Hydraulic gradient i", output_unit="-",
            inputs=(_in("dh", "Head difference", "m"),
                    _in("L", "Flow path length", "m")),
            description="Head drop per unit length along the flow path.",
            reference="i = Δh / L",
        ),
        Formula(
            id="darcy_flow", name="Darcy flow (Q = K × i × A)", category="Groundwater",
            expression="K * i * A", output_name="Discharge Q", output_unit="m³/s",
            inputs=(_in("K", "Hydraulic conductivity", "m/s"),
                    _in("i", "Hydraulic gradient", "-"),
                    _in("A", "Cross-sectional area", "m²")),
            description="Groundwater flow through a porous medium.",
            reference="Darcy's law",
        ),
        Formula(
            id="seepage_velocity", name="Seepage velocity", category="Groundwater",
            expression="K * i / ne", output_name="Seepage velocity v", output_unit="m/s",
            inputs=(_in("K", "Hydraulic conductivity", "m/s"),
                    _in("i", "Hydraulic gradient", "-"),
                    _in("ne", "Effective porosity", "-")),
            description="Average linear velocity of groundwater.",
            reference="v = K i / n_e",
        ),
        Formula(
            id="k_from_permeability", name="Hydraulic conductivity from permeability",
            category="Groundwater",
            expression="k * rho * g / mu", output_name="Hydraulic conductivity K",
            output_unit="m/s",
            inputs=(_in("k", "Intrinsic permeability", "m²"),
                    _in("rho", "Fluid density", "kg/m³", 1000),
                    _in("g", "Gravity", "m/s²", 9.81),
                    _in("mu", "Dynamic viscosity", "Pa·s", 0.001002)),
            description="Converts intrinsic permeability to hydraulic conductivity for water at about 20 °C.",
            reference="K = k ρ g / μ",
        ),
        Formula(
            id="transmissivity", name="Transmissivity", category="Groundwater",
            expression="K * b", output_name="Transmissivity T", output_unit="m²/s",
            inputs=(_in("K", "Hydraulic conductivity", "m/s"),
                    _in("b", "Aquifer thickness", "m")),
            description="Aquifer capacity to transmit water.",
            reference="T = K b",
        ),
        Formula(
            id="thiem_confined", name="Thiem well equation (confined)", category="Groundwater",
            expression="2 * pi * K * b * (h2 - h1) / log(r2 / r1)",
            output_name="Pumping rate Q", output_unit="m³/s",
            inputs=(_in("K", "Hydraulic conductivity", "m/s"),
                    _in("b", "Aquifer thickness", "m"),
                    _in("h1", "Head at inner radius r1", "m"),
                    _in("h2", "Head at outer radius r2", "m"),
                    _in("r1", "Inner radius", "m"),
                    _in("r2", "Outer radius", "m")),
            description="Steady-state confined aquifer with a pumping well. Needs two observation points.",
            reference="Thiem (1906)",
        ),
        Formula(
            id="reynolds", name="Reynolds number", category="Pipe flow",
            expression="rho * V * D / mu", output_name="Reynolds number Re", output_unit="-",
            inputs=(_in("V", "Mean velocity", "m/s"),
                    _in("D", "Diameter or hydraulic diameter", "m"),
                    _in("rho", "Fluid density", "kg/m³", 1000),
                    _in("mu", "Dynamic viscosity", "Pa·s", 0.001002)),
            description="Below about 2300 flow is laminar; above about 4000 it is turbulent.",
            reference="Re = ρ V D / μ",
        ),
        Formula(
            id="pressure_head", name="Pressure head", category="Pipe flow",
            expression="P / (rho * g)", output_name="Pressure head h", output_unit="m",
            inputs=(_in("P", "Gauge pressure", "Pa"),
                    _in("rho", "Fluid density", "kg/m³", 1000),
                    _in("g", "Gravity", "m/s²", 9.81)),
            description="Converts pressure to equivalent water column height.",
            reference="h = P / ρ g",
        ),
        Formula(
            id="ore_tonnage", name="Ore tonnage from volume", category="Resource",
            expression="V * rho", output_name="Tonnage", output_unit="t",
            inputs=(_in("V", "Block volume", "m³"),
                    _in("rho", "Bulk density", "t/m³")),
            description="Tonnes of rock in a block from its volume and bulk density.",
            reference="Tonnage = volume × density",
        ),
        Formula(
            id="contained_metal", name="Contained metal", category="Resource",
            expression="T * grade / 100", output_name="Contained metal", output_unit="t",
            inputs=(_in("T", "Tonnage", "t"),
                    _in("grade", "Grade", "%")),
            description="Metal in tonnes from ore tonnage and percentage grade.",
            reference="Metal = tonnage × grade",
        ),
        Formula(
            id="m3s_to_lps", name="Convert m³/s to L/s", category="Units",
            expression="Q * 1000", output_name="Discharge", output_unit="L/s",
            inputs=(_in("Q", "Discharge", "m³/s"),),
            description="Unit conversion.", reference="1 m³ = 1000 L",
        ),
        Formula(
            id="m3s_to_gpm", name="Convert m³/s to US gpm", category="Units",
            expression="Q * 15850.32", output_name="Discharge", output_unit="gpm",
            inputs=(_in("Q", "Discharge", "m³/s"),),
            description="Unit conversion.", reference="1 m³/s = 15850.32 US gpm",
        ),
    )
}


def list_formulas() -> list[dict[str, Any]]:
    return [asdict(f) for f in FORMULAS.values()]


def _finite(value: Any, name: str) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"'{name}' must be a number.") from exc
    if not math.isfinite(number):
        raise ValueError(f"'{name}' must be a finite number.")
    return number


def _run(expression: str, names: dict[str, float]) -> float:
    if len(expression) > MAX_EXPRESSION_LENGTH:
        raise ValueError("Expression is too long.")
    evaluator = SimpleEval(
        names={**_CONSTANTS, **names},
        functions=_FUNCTIONS,
    )
    try:
        result = evaluator.eval(expression)
    except ZeroDivisionError as exc:
        raise ValueError("Division by zero. Check the input values.") from exc
    except ValueError as exc:
        raise ValueError(f"Math error: {exc}. Check the input signs and ranges.") from exc
    except Exception as exc:  # simpleeval raises several exception types
        raise ValueError(f"Could not evaluate the expression: {exc}") from exc

    if isinstance(result, bool) or not isinstance(result, (int, float)):
        raise ValueError("The expression did not produce a number.")
    if not math.isfinite(result):
        raise ValueError("The result is not a finite number.")
    return float(result)


def evaluate_formula(formula_id: str, values: dict[str, Any]) -> dict[str, Any]:
    formula = FORMULAS.get(formula_id)
    if formula is None:
        raise KeyError(formula_id)

    resolved: dict[str, float] = {}
    missing: list[str] = []
    for item in formula.inputs:
        raw = values.get(item.name, item.default)
        if raw is None:
            missing.append(f"{item.label} ({item.name})")
        else:
            resolved[item.name] = _finite(raw, item.name)
    if missing:
        raise ValueError("Missing inputs: " + ", ".join(missing))

    return {
        "formula_id": formula.id,
        "output_name": formula.output_name,
        "output_unit": formula.output_unit,
        "result": _run(formula.expression, resolved),
        "inputs": resolved,
        "expression": formula.expression,
    }


def evaluate_custom(expression: str, values: dict[str, Any]) -> dict[str, Any]:
    expression = expression.strip()
    if not expression:
        raise ValueError("Enter an expression.")
    names = {key: _finite(val, key) for key, val in values.items()}
    return {
        "formula_id": None,
        "output_name": "Result",
        "output_unit": "",
        "result": _run(expression, names),
        "inputs": names,
        "expression": expression,
    }
