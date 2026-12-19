import HomeClient from "@/components/HomeClient";
import { MAX_FILE_SIZE, MAX_TEXT_SIZE } from "@/lib/config";

export default function HomePage() {
  return <HomeClient maxFileSize={MAX_FILE_SIZE} maxTextSize={MAX_TEXT_SIZE} />;
}
