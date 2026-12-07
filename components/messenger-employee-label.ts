import type { CatalogEntry, Employee } from "../lib/workspace";

export function employeeDetail(person: Employee, people: Employee[], departments: CatalogEntry[]): string {
  const department = departments.find(item => item.id === person.departmentId)?.name ?? "소속 미지정";
  const namesakes = people.filter(other => other.id !== person.id && other.name === person.name);
  if (!namesakes.length) return department;
  const detail = department + " · 내선 " + person.extension;
  const identical = namesakes.some(other => other.departmentId === person.departmentId && other.extension === person.extension);
  return identical ? detail + " · 계정 " + person.id : detail;
}
