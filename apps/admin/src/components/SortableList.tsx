import type { ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { IconButton } from "@hungernet/ui";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";

export interface SortableListProps<T> {
  items: T[];
  getId: (item: T) => string;
  onReorder: (items: T[]) => void;
  renderItem: (item: T, index: number) => ReactNode;
  /** Accessible name of the drag handle for an item. */
  handleLabel: (item: T) => string;
  disabled?: boolean;
}

/**
 * Reusable vertical drag-and-drop list (pointer, touch, and keyboard: focus the handle,
 * press Space, use the arrow keys, press Space again). Also offers move up/down buttons.
 */
export function SortableList<T>({ items, getId, onReorder, renderItem, handleLabel, disabled }: SortableListProps<T>) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = items.map(getId);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    onReorder(arrayMove(items, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };

  const move = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= items.length) return;
    onReorder(arrayMove(items, index, target));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={disabled}>
        <ol className="admin-sortable">
          {items.map((item, index) => (
            <SortableRow
              key={getId(item)}
              id={getId(item)}
              index={index}
              count={items.length}
              label={handleLabel(item)}
              disabled={disabled}
              onMove={(offset) => move(index, offset)}
            >
              {renderItem(item, index)}
            </SortableRow>
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({
  id,
  index,
  count,
  label,
  disabled,
  onMove,
  children,
}: {
  id: string;
  index: number;
  count: number;
  label: string;
  disabled?: boolean;
  onMove: (offset: number) => void;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });
  return (
    <li
      ref={setNodeRef}
      className="admin-sortable-row"
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="admin-sortable-handle"
        aria-label={`Reorder ${label}`}
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={16} />
      </button>
      <span className="admin-sortable-position hn-tabular">{index + 1}</span>
      <div className="admin-sortable-content">{children}</div>
      <div className="hn-cluster" style={{ gap: 2 }}>
        <IconButton size="sm" label={`Move ${label} up`} icon={<ArrowUp />} disabled={disabled || index === 0} onClick={() => onMove(-1)} />
        <IconButton
          size="sm"
          label={`Move ${label} down`}
          icon={<ArrowDown />}
          disabled={disabled || index === count - 1}
          onClick={() => onMove(1)}
        />
      </div>
    </li>
  );
}
