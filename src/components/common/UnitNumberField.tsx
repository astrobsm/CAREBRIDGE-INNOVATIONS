/**
 * A number box for a form that keeps its value as TEXT (or a number) in the
 * unit its store has always used, with a unit selector beside it. The chosen
 * unit is this device's remembered unit for the analyte (useAnalyteUnit; SI by
 * default), shared with every other box and calculator.
 *
 * In the stored unit the box is the form's own box: the typed text reaches the
 * form unchanged and the value is shown as the form holds it, so the form
 * parses, validates and stores exactly what it did before. In another unit each
 * keystroke is converted to the stored unit before it reaches the form.
 *
 * Unlike <UnitValueInput> (number in, number out) this passes the form's own
 * input props through (placeholder, step, id, required) and leaves parsing to
 * the form, so a form that used Number(), parseFloat() or valueAsNumber keeps
 * its own rule. The storage-free core is ./UnitNumberInput.
 */
import { useAnalyteUnit } from './UnitSelect';
import { UnitNumberInput, type UnitNumberProps } from './UnitNumberInput';

export { storedTextOf, shownTextOf, LocalUnitNumberField, type UnitNumberProps } from './UnitNumberInput';

export default function UnitNumberField(props: UnitNumberProps) {
  const [unit, chooseUnit] = useAnalyteUnit(props.analyte);
  return <UnitNumberInput {...props} unit={unit} onUnitChange={chooseUnit} />;
}
