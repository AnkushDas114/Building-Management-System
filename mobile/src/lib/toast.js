import { Alert, Platform, ToastAndroid } from "react-native";

const show = (text) => (Platform.OS === "android" ? ToastAndroid.show(text, ToastAndroid.LONG) : Alert.alert(text));
export const toast = { success: show, error: show };
