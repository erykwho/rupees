"use client";

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent,
  type Modifier,
  type MouseSensorOptions,
  type TouchSensorOptions,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";

export const DRAG_REORDERING_DATA_ATTR = "dragReordering";

const INTERACTIVE_TAGS = new Set([
  "BUTTON",
  "A",
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "OPTION",
  "LABEL",
]);

function isInteractiveDescendant(
  target: EventTarget | null,
  boundary: EventTarget | null
): boolean {
  let current: Element | null =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;

  while (current && current !== boundary) {
    if (
      INTERACTIVE_TAGS.has(current.tagName) ||
      current.getAttribute("role") === "button" ||
      current.getAttribute("role") === "link" ||
      current.getAttribute("contenteditable") === "true" ||
      current.getAttribute("data-no-dnd") === "true"
    ) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

class SmartMouseSensor extends MouseSensor {
  static activators = [
    {
      eventName: "onMouseDown" as const,
      handler: (
        { nativeEvent: event, currentTarget }: ReactMouseEvent,
        { onActivation }: MouseSensorOptions
      ) => {
        // Primary mouse button only, ignoring clicks on nested buttons/links/inputs
        if (event.button !== 0) {
          return false;
        }
        if (isInteractiveDescendant(event.target, currentTarget)) {
          return false;
        }
        onActivation?.({ event });
        return true;
      },
    },
  ];
}

class SmartTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: "onTouchStart" as const,
      handler: (
        { nativeEvent: event, currentTarget }: ReactTouchEvent,
        { onActivation }: TouchSensorOptions
      ) => {
        // Single-finger press only, ignoring taps on nested buttons/links/inputs
        if (event.touches.length !== 1) {
          return false;
        }
        if (isInteractiveDescendant(event.target, currentTarget)) {
          return false;
        }
        onActivation?.({ event });
        return true;
      },
    },
  ];
}

const restrictToVerticalAxis: Modifier = ({ transform }) => ({
  ...transform,
  x: 0,
});

const VERTICAL_MODIFIERS: Modifier[] = [restrictToVerticalAxis];
const NO_MODIFIERS: Modifier[] = [];

const PT_BR_ACCESSIBILITY = {
  screenReaderInstructions: {
    draggable:
      "Para reordenar este item, pressione espaço ou enter, use as setas para mover e pressione espaço novamente para soltar.",
  },
  announcements: {
    onDragStart: () => "Item selecionado para reordenação.",
    onDragOver: () => "Posição de destino atualizada.",
    onDragEnd: () => "Item solto na nova posição.",
    onDragCancel: () => "Reordenação cancelada.",
  },
};

function setGlobalDragReordering(active: boolean) {
  if (typeof document === "undefined") return;
  if (active) {
    document.documentElement.dataset[DRAG_REORDERING_DATA_ATTR] = "true";
  } else {
    delete document.documentElement.dataset[DRAG_REORDERING_DATA_ATTR];
  }
}

interface SortableItemWrapperProps {
  id: string;
  disabled: boolean;
  className?: string;
  children: (state: { isDragging: boolean }) => ReactNode;
}

function SortableItemWrapper({
  id,
  disabled,
  className,
  children,
}: SortableItemWrapperProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    disabled,
    attributes: {
      roleDescription: "item reordenável",
    },
  });

  const style: CSSProperties = {
    // Use Translate (not Transform) so variable-height rows/cards never stretch
    transform: CSS.Translate.toString(transform),
    transition,
    WebkitTouchCallout: disabled ? undefined : "none",
  };

  // Omit role="button" from the wrapper to avoid nested interactive landmarks around inner buttons
  const { role: _unusedRole, ...safeAttributes } = attributes;
  void _unusedRole;

  return (
    <div
      ref={(node) => {
        setNodeRef(node);
        setActivatorNodeRef(node);
      }}
      style={style}
      {...(disabled ? {} : safeAttributes)}
      {...(disabled ? {} : listeners)}
      onContextMenu={
        disabled
          ? undefined
          : (event) => {
              if (!isInteractiveDescendant(event.target, event.currentTarget)) {
                event.preventDefault();
              }
            }
      }
      className={cn(
        !disabled &&
          "select-none cursor-grab active:cursor-grabbing [&_a]:cursor-pointer [&_button]:cursor-pointer",
        isDragging && "z-10 opacity-35",
        className
      )}
    >
      {children({ isDragging })}
    </div>
  );
}

const emptySubscribe = () => () => {};
function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export interface SortableReorderListProps<T extends { id: string }> {
  /** Deterministic DndContext ID to guarantee SSR/client hydration parity. */
  contextId: string;
  items: readonly T[];
  layout: "list" | "grid";
  disabled?: boolean;
  containerClassName?: string;
  itemClassName?: string;
  overlayClassName?: string;
  onReorder: (activeId: string, overId: string) => void;
  renderItem: (item: T, state: { isDragging: boolean; isOverlay: boolean }) => ReactNode;
}

export function SortableReorderList<T extends { id: string }>({
  contextId,
  items,
  layout,
  disabled = false,
  containerClassName,
  itemClassName,
  overlayClassName,
  onReorder,
  renderItem,
}: SortableReorderListProps<T>) {
  const isClient = useIsClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const canReorder = !disabled && items.length >= 2;

  const sensors = useSensors(
    useSensor(SmartTouchSensor, {
      activationConstraint: {
        delay: 250,
        tolerance: 8,
      },
    }),
    useSensor(SmartMouseSensor, {
      activationConstraint: {
        delay: 180,
        tolerance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Ensure global pull-to-refresh lock is always cleared on unmount
  useEffect(() => {
    return () => {
      setGlobalDragReordering(false);
    };
  }, []);

  const itemIds = useMemo(() => items.map((item) => item.id), [items]);
  const activeItem = useMemo(
    () => (activeId ? items.find((item) => item.id === activeId) ?? null : null),
    [activeId, items]
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
    setGlobalDragReordering(true);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(15);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    setGlobalDragReordering(false);
    setActiveId(null);

    const { active, over } = event;
    if (!over || active.id === over.id) return;
    onReorder(String(active.id), String(over.id));
  }

  function handleDragCancel(_event: DragCancelEvent) {
    void _event;
    setGlobalDragReordering(false);
    setActiveId(null);
  }

  if (!canReorder) {
    return (
      <div className={containerClassName}>
        {items.map((item) => (
          <div key={item.id} className={itemClassName}>
            {renderItem(item, { isDragging: false, isOverlay: false })}
          </div>
        ))}
      </div>
    );
  }

  const dragOverlay = (
    <DragOverlay
      dropAnimation={{
        duration: 180,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
      }}
    >
      {activeItem ? (
        <div
          className={cn(
            "pointer-events-none select-none cursor-grabbing scale-[1.015] shadow-xl ring-2 ring-brand-500/60",
            overlayClassName
          )}
        >
          {renderItem(activeItem, { isDragging: true, isOverlay: true })}
        </div>
      ) : null}
    </DragOverlay>
  );

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={layout === "list" ? VERTICAL_MODIFIERS : NO_MODIFIERS}
      accessibility={PT_BR_ACCESSIBILITY}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <SortableContext
        items={itemIds}
        strategy={
          layout === "list" ? verticalListSortingStrategy : rectSortingStrategy
        }
      >
        <div className={containerClassName}>
          {items.map((item) => (
            <SortableItemWrapper
              key={item.id}
              id={item.id}
              disabled={!canReorder}
              className={itemClassName}
            >
              {({ isDragging }) =>
                renderItem(item, { isDragging, isOverlay: false })
              }
            </SortableItemWrapper>
          ))}
        </div>
      </SortableContext>

      {isClient ? createPortal(dragOverlay, document.body) : null}
    </DndContext>
  );
}
