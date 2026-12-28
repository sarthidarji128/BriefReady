// Sample requests shown on the start screen. They are written to resemble the
// messages freelancers receive; they are illustrative, not real client data.

export interface Sample {
  id: string;
  label: string;
  text: string;
}

export const SAMPLES: Sample[] = [
  {
    id: "bakery",
    label: "Bakery website",
    text: "Hi! We're opening our second bakery branch next month and need a modern website ASAP. It should have a home page, menu, and a contact page with a map. We'd like online orders too if possible. Keep it simple and clean. Our logo is ready, I'll send photos later. Budget is around 40,000.",
  },
  {
    id: "minimal",
    label: "“Build a modern website quickly”",
    text: "Build a modern website quickly.",
  },
  {
    id: "fitness",
    label: "Fitness app",
    text: "Hey, I run a small gym and want a mobile app for my members. They should be able to book classes and get reminders. Maybe a diet section too, not sure yet. It needs to work on both iOS and Android. We already have the logo and brand colours. Would love to launch by 15 March. Budget under $3,000. Make it user-friendly and fun.",
  },
  {
    id: "logo",
    label: "Logo request",
    text: "Need a logo for my new coffee brand called Bean There. Something unique and premium, kind of like the big cafe chains. I'd like a few options to choose from. Colours should be brown and cream. Please send it quickly, we are printing packaging soon.",
  },
  {
    id: "dashboard",
    label: "Inventory dashboard",
    text: "We need a web app to manage inventory for our 3 warehouses. Staff should log in, update stock, and managers should see reports. Right now everything is in Excel. Should be simple and fast, nothing fancy. About 25 employees will use it. Can you also handle hosting? We want it before the festival season.",
  },
];
