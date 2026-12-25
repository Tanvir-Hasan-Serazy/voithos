export function createGreeting(date = new Date()): string {
  const hour = date.getHours();
  const salutation =
    hour >= 5 && hour < 12
      ? "Good morning"
      : hour >= 12 && hour < 17
        ? "Good afternoon"
        : "Good evening";

  return `Hello sir, ${salutation}. What should we do today?`;
}
