/** Props every task-panel section receives. Sections fetch their own data via their own server actions. */
export type TaskSectionProps = {
  taskId: string;
  /** Human key, e.g. "WEB-12". */
  taskKey: string;
  canEdit: boolean;
};
