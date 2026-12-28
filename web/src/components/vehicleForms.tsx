import { ChevronDown } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { addMonths, formatDateLong } from '../lib/dates'
import { documentTypeLabel, fuelTypeLabel, fuelUnit, maintenanceTypeLabel, number } from '../lib/format'
import { useStore } from '../store/AppStore'
import type { FuelType, Id, ISODate, MaintenanceType, Vehicle, VehicleDocument, VehicleDocumentType } from '../types'
import { ErrorText, OwnerField, PrivateField, useMembers } from './forms'
import { Button, Chips, Field, Input, Modal, MoneyInput, Select, Textarea, Toggle, cx } from './ui'

// Forms for the Vehicle Companion. Each maps to an API endpoint we expect to
// build (e.g. addFuelLog → POST /api/vehicles/{id}/fuel).

const num = (v: string) => (v === '' ? '' : Number(v))

function PayerSelect({ value, onChange }: { value: Id; onChange: (v: Id) => void }) {
  const { raw } = useStore()
  const members = useMembers()
  if (members.length < 2) return null
  return (
    <Field label="Paid by">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {members.map((u) => (
          <option key={u.id} value={u.id}>
            {u.id === raw.currentUserId ? 'You' : u.name}
          </option>
        ))}
      </Select>
    </Field>
  )
}

function Footer({ onClose, onSave, label }: { onClose: () => void; onSave: () => void; label: string }) {
  return (
    <>
      <Button variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      <Button onClick={onSave}>{label}</Button>
    </>
  )
}

// ---------------------------------------------------------------- Vehicle

export function VehicleFormModal({ vehicle, onClose, onSaved }: { vehicle?: Vehicle; onClose: () => void; onSaved?: (id: Id) => void }) {
  const { raw, saveVehicle } = useStore()
  const members = useMembers()
  const [name, setName] = useState(vehicle?.name ?? '')
  const [type, setType] = useState<Vehicle['type']>(vehicle?.type ?? 'car')
  const [registration, setRegistration] = useState(vehicle?.registration ?? '')
  const [makeModel, setMakeModel] = useState(vehicle?.makeModel ?? '')
  const [fuelType, setFuelType] = useState<FuelType>(vehicle?.fuelType ?? 'petrol')
  const [odometer, setOdometer] = useState<number | ''>(vehicle?.odometer ?? '')
  const [responsible, setResponsible] = useState<Id>(vehicle?.responsibleUserId ?? raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(!!vehicle?.isPrivate)
  const [owner, setOwner] = useState<Id>(vehicle?.ownerUserId ?? raw.currentUserId)
  const [error, setError] = useState('')

  const save = () => {
    if (!name.trim()) return setError('Give the vehicle a name, e.g. “Family car”.')
    if (!registration.trim()) return setError('Enter the registration number.')
    if (odometer !== '' && odometer < 0) return setError('The odometer reading can’t be negative.')
    const id = saveVehicle(
      {
        name: name.trim(),
        type,
        registration: registration.trim().toUpperCase(),
        makeModel: makeModel.trim(),
        purchaseDate: vehicle?.purchaseDate, // no longer asked for; kept if it was set before
        fuelType,
        odometer: odometer === '' ? undefined : odometer,
        ownerUserId: owner,
        responsibleUserId: responsible,
        isPrivate,
      },
      vehicle?.id,
    )
    onSaved?.(id)
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={vehicle ? `Edit ${vehicle.name}` : 'Add a vehicle'} footer={<Footer onClose={onClose} onSave={save} label={vehicle ? 'Save changes' : 'Add vehicle'} />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Family car" autoFocus />
        </Field>
        <Field label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value as Vehicle['type'])}>
            <option value="car">Car</option>
            <option value="bike">Bike / scooter</option>
          </Select>
        </Field>
        <Field label="Registration number">
          <Input value={registration} onChange={(e) => setRegistration(e.target.value)} placeholder="KA 01 AB 1234" />
        </Field>
        <Field label="Fuel">
          <Select value={fuelType} onChange={(e) => setFuelType(e.target.value as FuelType)}>
            {Object.entries(fuelTypeLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Make & model (optional)">
          <Input value={makeModel} onChange={(e) => setMakeModel(e.target.value)} placeholder="e.g. Maruti Baleno" />
        </Field>
        <Field label="Odometer (optional)" hint="Only if you know it. Fuel and service entries with a reading keep it up to date.">
          <Input type="number" inputMode="numeric" min={0} value={odometer} onChange={(e) => setOdometer(num(e.target.value))} placeholder="km" />
        </Field>
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={vehicle?.ownerUserId} what="this vehicle, its fuel, service and documents" className="sm:col-span-2" />
        <OwnerField value={owner} onChange={setOwner} savedOwner={vehicle?.ownerUserId} isPrivate={isPrivate} className="sm:col-span-2" />
        {members.length > 1 && !isPrivate && (
          <Field label="Responsible" hint="Who looks after servicing and renewals.">
            <Select value={responsible} onChange={(e) => setResponsible(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

/** A "More details" section that stays folded until wanted. */
function MoreDetails({ open, onToggle, label, children }: { open: boolean; onToggle: () => void; label: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 sm:col-span-2">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium text-slate-700">
        {label}
        <ChevronDown className={cx('size-4 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="grid grid-cols-1 gap-4 border-t border-slate-200 p-3 sm:grid-cols-2">{children}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- Fuel

export function FuelLogModal({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const { raw, today, addFuelLog } = useStore()
  const unit = fuelUnit(vehicle.fuelType)
  const unitWord = unit === 'L' ? 'litres' : 'kWh'
  // People who log litres and readings get the details open; everyone else just enters the amount.
  const tracksMileage = raw.fuelLogs.some((f) => f.vehicleId === vehicle.id && f.litres && f.odometer)
  const [details, setDetails] = useState(tracksMileage)
  const [date, setDate] = useState<ISODate>(today)
  const [quantity, setQuantity] = useState<number | ''>('')
  const [total, setTotal] = useState<number | ''>('')
  const [odometer, setOdometer] = useState<number | ''>('')
  const [fullTank, setFullTank] = useState(true)
  const [station, setStation] = useState('')
  const [paidBy, setPaidBy] = useState<Id>(raw.currentUserId)
  const [error, setError] = useState('')

  const save = () => {
    if (total === '' || total <= 0) return setError('Enter the amount paid.')
    if (quantity !== '' && quantity <= 0) return setError(`Leave ${unitWord} empty, or enter more than 0.`)
    if (odometer !== '' && odometer <= 0) return setError('Leave the odometer empty, or enter the reading.')
    addFuelLog({
      vehicleId: vehicle.id,
      date,
      totalCost: total,
      litres: quantity === '' ? undefined : quantity,
      odometer: odometer === '' ? undefined : odometer,
      // A full tank only means something for mileage (litres and a reading).
      fullTank: quantity !== '' && odometer !== '' ? fullTank : false,
      station: station.trim() || undefined,
      paidByUserId: paidBy,
    })
    onClose()
  }

  const perUnit = quantity && total ? total / quantity : undefined

  return (
    <Modal open onClose={onClose} title={`Add fuel · ${vehicle.name}`} footer={<Footer onClose={onClose} onSave={save} label="Add entry" />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Amount paid" hint={perUnit ? `≈ ₹${perUnit.toFixed(2)} per ${unit === 'L' ? 'litre' : 'kWh'}` : undefined}>
          <MoneyInput value={total} onChange={setTotal} autoFocus />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <PayerSelect value={paidBy} onChange={setPaidBy} />
        <MoreDetails open={details} onToggle={() => setDetails((d) => !d)} label="More details (for mileage)">
          <p className="text-xs text-slate-500 sm:col-span-2">
            Optional. Mileage is worked out from fills that have {unitWord} and an odometer reading
            {vehicle.odometer ? ` (last known reading: ${number(vehicle.odometer)} km)` : ''}.
          </p>
          <Field label={unit === 'L' ? 'Litres' : 'kWh'}>
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={quantity} onChange={(e) => setQuantity(num(e.target.value))} />
          </Field>
          <Field label="Odometer (km)">
            <Input type="number" inputMode="numeric" min={0} value={odometer} onChange={(e) => setOdometer(num(e.target.value))} />
          </Field>
          <div className="sm:col-span-2">
            <Toggle checked={fullTank} onChange={setFullTank} label="Filled to full" description="Mileage is counted between full fills; partial fills are added to the next one." />
          </div>
          <Field label="Station">
            <Input value={station} onChange={(e) => setStation(e.target.value)} />
          </Field>
        </MoreDetails>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ---------------------------------------------------------------- Maintenance

type NextPick = 'none' | '3' | '6' | '12' | 'date'

export function MaintenanceModal({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const { raw, today, addMaintenance } = useStore()
  const [type, setType] = useState<MaintenanceType>('service')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState<ISODate>(today)
  const [odometer, setOdometer] = useState<number | ''>('')
  const [cost, setCost] = useState<number | ''>('')
  const [centre, setCentre] = useState('')
  const [notes, setNotes] = useState('')
  // Next service by date, so it always gets a reminder; a periodic service suggests 6 months.
  const [nextPick, setNextPick] = useState<NextPick>('6')
  const [nextDate, setNextDate] = useState<ISODate | ''>('')
  const [nextKm, setNextKm] = useState<number | ''>('')
  const [details, setDetails] = useState(false)
  const [paidBy, setPaidBy] = useState<Id>(raw.currentUserId)
  const [error, setError] = useState('')

  const nextDue: ISODate | undefined = nextPick === 'none' ? undefined : nextPick === 'date' ? nextDate || undefined : addMonths(date, Number(nextPick))

  const save = () => {
    if (cost === '' || cost < 0) return setError('Enter the cost (0 if it was free).')
    if (nextPick === 'date' && !nextDate) return setError('Pick the next service date, or choose another option.')
    if (nextDue && nextDue <= date) return setError('The next service date should be after this one.')
    if (odometer !== '' && odometer <= 0) return setError('Leave the odometer empty, or enter the reading.')
    if (nextKm !== '' && odometer !== '' && nextKm <= odometer) return setError('The next service reading should be above this one.')
    addMaintenance({
      vehicleId: vehicle.id,
      type,
      title: title.trim() || maintenanceTypeLabel[type],
      date,
      odometer: odometer === '' ? undefined : odometer,
      cost,
      serviceCentre: centre.trim() || undefined,
      notes: notes.trim() || undefined,
      nextDueDate: nextDue,
      nextDueOdometer: nextKm === '' ? undefined : nextKm,
      paidByUserId: paidBy,
    })
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={`Add service · ${vehicle.name}`} size="lg" footer={<Footer onClose={onClose} onSave={save} label="Add record" />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Type">
          <Select
            value={type}
            onChange={(e) => {
              const t = e.target.value as MaintenanceType
              setType(t)
              // Periodic services come round again; repairs and parts usually don't.
              if (nextPick !== 'date') setNextPick(t === 'service' || t === 'oil' ? '6' : 'none')
            }}
          >
            {Object.entries(maintenanceTypeLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cost">
          <MoneyInput value={cost} onChange={setCost} autoFocus />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <PayerSelect value={paidBy} onChange={setPaidBy} />
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-medium text-slate-700">Next service</p>
          <Chips
            value={nextPick}
            onChange={setNextPick}
            options={[
              { value: 'none', label: 'Not needed' },
              { value: '3', label: 'In 3 months' },
              { value: '6', label: 'In 6 months' },
              { value: '12', label: 'In 1 year' },
              { value: 'date', label: 'Pick a date' },
            ]}
          />
          {nextPick === 'date' && <Input type="date" className="mt-2 max-w-xs" value={nextDate} min={date} onChange={(e) => setNextDate(e.target.value)} aria-label="Next service date" />}
          {nextDue && <p className="mt-1.5 text-xs text-slate-500">You’ll be reminded before {formatDateLong(nextDue)}.</p>}
        </div>
        <MoreDetails open={details} onToggle={() => setDetails((d) => !d)} label="More details (optional)">
          <Field label="Title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={maintenanceTypeLabel[type]} />
          </Field>
          <Field label="Service centre">
            <Input value={centre} onChange={(e) => setCentre(e.target.value)} />
          </Field>
          <Field label="Odometer (km)" hint={vehicle.odometer ? `Last known: ${number(vehicle.odometer)} km` : undefined}>
            <Input type="number" inputMode="numeric" min={0} value={odometer} onChange={(e) => setOdometer(num(e.target.value))} />
          </Field>
          <Field label="Next service at (km)" hint="Whichever comes first, with the date.">
            <Input type="number" inputMode="numeric" min={0} value={nextKm} onChange={(e) => setNextKm(num(e.target.value))} placeholder={odometer ? String(Number(odometer) + 10000) : ''} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </Field>
        </MoreDetails>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ---------------------------------------------------------------- Documents

export function DocumentModal({ vehicle, doc, onClose }: { vehicle: Vehicle; doc?: VehicleDocument; onClose: () => void }) {
  const { today, saveVehicleDocument } = useStore()
  const [type, setType] = useState<VehicleDocumentType>(doc?.type ?? 'insurance')
  const [label, setLabel] = useState(doc?.label ?? '')
  // Renewing: start from a year after the old expiry (6 months for PUC).
  const [expiresOn, setExpiresOn] = useState<ISODate>(doc ? addMonths(doc.expiresOn, doc.type === 'puc' ? 6 : 12) : addMonths(today, 12))
  const [reference, setReference] = useState(doc?.reference ?? '')
  const [error, setError] = useState('')

  const save = () => {
    if (!expiresOn) return setError('Enter the expiry date.')
    if (doc && expiresOn <= doc.expiresOn) return setError('The new expiry should be after the current one.')
    saveVehicleDocument(
      { vehicleId: vehicle.id, type, label: label.trim() || documentTypeLabel[type], expiresOn, reference: reference.trim() || undefined },
      doc?.id,
    )
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={doc ? `Renew ${documentTypeLabel[doc.type].toLowerCase()} · ${vehicle.name}` : `Add document · ${vehicle.name}`}
      description={doc ? `Currently valid until ${formatDateLong(doc.expiresOn)}. Reminders move to the new date.` : 'You’ll get reminders 30 and 7 days before it expires.'}
      footer={<Footer onClose={onClose} onSave={save} label={doc ? 'Save renewal' : 'Add document'} />}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Document">
          <Select value={type} onChange={(e) => setType(e.target.value as VehicleDocumentType)} disabled={!!doc}>
            {Object.entries(documentTypeLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Label (optional)">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={type === 'insurance' ? 'e.g. ICICI Lombard comprehensive' : documentTypeLabel[type]} />
        </Field>
        <Field label={doc ? 'New expiry date' : 'Expires on'}>
          <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} autoFocus />
        </Field>
        <Field label="Policy / certificate no. (optional)">
          <Input value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}
